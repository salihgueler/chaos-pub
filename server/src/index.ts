/**
 * Back office entry point: connect to the emulator, bootstrap, serve /health and
 * the WebSocket. Milestone 1 sends `hello` on connect, echoes `echo` messages, and
 * streams an empty-bar snapshot at 10 Hz so the front of house has a clock to show.
 */
import { createServer } from "node:http";
import { WebSocketServer, type WebSocket } from "ws";
import { PROTOCOL_VERSION, isClientMessage, type ServerMessage } from "@chaos-pub/shared";
import { createClients, emulatorBuild, installHint, resolveEmulator, EmulatorNotRunningError } from "./emulator.js";
import { bootstrap, type Resources } from "./bootstrap.js";
import { PubAws } from "./pubAws.js";
import { Game } from "./game.js";

const PORT = Number.parseInt(process.env.PUB_SERVER_PORT ?? "8787", 10);
const SNAPSHOT_HZ = 10;

function log(line: string): void {
  process.stdout.write(`[server] ${line}\n`);
}

function seedFromArgs(): number {
  const i = process.argv.indexOf("--seed");
  const fromArg = i >= 0 ? process.argv[i + 1] : undefined;
  const raw = fromArg ?? process.env.PUB_SEED ?? String(Date.now() % 100_000);
  const n = Number.parseInt(raw, 10);
  return Number.isFinite(n) ? n : 42;
}

function send(ws: WebSocket, message: ServerMessage): void {
  if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(message));
}

async function main(): Promise<void> {
  let config;
  try {
    config = resolveEmulator();
  } catch (e) {
    if (e instanceof EmulatorNotRunningError) {
      process.stderr.write(`${e.message}\n\n${installHint()}\n`);
      process.exitCode = 2;
      return;
    }
    throw e;
  }
  const aws = createClients(config);
  const build = emulatorBuild();
  log(`emulator ${build} at ${config.endpoint} (${config.home})`);

  let resources: Resources;
  try {
    resources = await bootstrap(aws, log);
  } catch (e) {
    const msg = e instanceof Error ? `${e.name}: ${e.message}` : String(e);
    process.stderr.write(`bootstrap failed against ${config.endpoint}: ${msg}\n`);
    process.stderr.write(`Is the emulator still running? Its files exist but it did not answer.\n`);
    process.exitCode = 3;
    return;
  }

  const seed = seedFromArgs();
  const pub = new PubAws(aws, resources.ordersQueueUrl, resources.announcementsQueueUrl, resources.walkoutsQueueUrl);
  // A previous night may have left orders on the queue (state survives while the
  // emulator runs). PurgeQueue where the build has it, receive-and-delete otherwise.
  const cleared = await pub.clearOrders();
  if (cleared.count > 0) log(`cleared ${cleared.count} stale orders from the last night (${cleared.by === "purge" ? "PurgeQueue" : "PurgeQueue is not implemented, so receive-and-delete"})`);
  const staleWalkouts = await pub.drainWalkouts();
  if (staleWalkouts > 0) log(`cleared ${staleWalkouts} walkouts from the last night`);
  const http = createServer();
  const wss = new WebSocketServer({ server: http, path: "/ws" });
  const broadcast = (message: ServerMessage): void => {
    for (const client of wss.clients) send(client, message);
  };
  let game = new Game(pub, { seed, emit: broadcast, emulatorBuild: build });
  let tick = 0;
  // PRD 6.12 booth mode: the bartender plays itself and a new night starts 15 s after closing.
  let booth = process.env.PUB_BOOTH === "1";
  let nextNightAt: number | null = null;
  let nightNo = 0;
  const startNewNight = async (): Promise<void> => {
    nightNo += 1;
    const drained = (await pub.clearOrders().catch(() => ({ count: 0 }))).count;
    game = new Game(pub, { seed: seed + nightNo, emit: broadcast, emulatorBuild: build });
    nextNightAt = null;
    log(`booth: night ${nightNo + 1} starts (seed ${seed + nightNo}, drained ${drained} stale orders)`);
  };
  const autopilot = async (): Promise<void> => {
    const snap = game.snapshot();
    if (snap.nightOver || snap.bartender.slumped) return;
    if (snap.offer) return game.answerOffer(snap.offer.openedAt % 3 === 0 ? "wine" : "beer"); // greedy, so the chaos shows
    if (snap.bartender.action !== "idle" || snap.bartender.walking) return;
    const payer = snap.patrons.find((p) => p.wantsToPay);
    if (payer) return game.settle(payer.id);
    // Serve the ticket in hand: walk to its patron, then Enter.
    if (snap.ticket) {
      if (snap.ticket.seat !== snap.bartender.stand) return game.walkTo(snap.ticket.seat);
      return game.act();
    }
    // Pick up the ticket closest to going cold: walk there, then Space.
    const next = [...snap.rail].sort((a, b) => b.visibilityElapsed - a.visibilityElapsed)[0];
    if (next) {
      if (next.seat !== snap.bartender.stand) return game.walkTo(next.seat);
      return game.pickUp();
    }
    if (!snap.happyHour.used && snap.clockMinutes > 200 && snap.patrons.length >= 3) return game.ringHappyHour();
  };

  http.on("request", (req, res) => {
    const url = new URL(req.url ?? "/", "http://127.0.0.1");
    if (url.pathname === "/health") {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ ok: true, emulator: build, tick, seed, resources: resources.list.length }));
      return;
    }
    if (url.pathname === "/receipt") {
      // The polaroid wall's click (PRD 6.7). The emulator sends no CORS headers, so the browser
      // cannot fetch the presigned URL cross-origin. The back office presigns it and streams the
      // bytes; the page sees a same-origin path and never holds a credential or the CA.
      const key = url.searchParams.get("key") ?? "";
      if (!/^receipts\/[A-Za-z0-9_-]+\/\d{3}\.txt$/.test(key)) {
        res.writeHead(400, { "content-type": "text/plain" });
        res.end("bad key");
        return;
      }
      void pub
        .fetchReceipt(key)
        .then(({ body, contentType, presignedUrl }) => {
          res.writeHead(200, { "content-type": contentType, "cache-control": "no-store", "x-presigned-url": presignedUrl });
          res.end(body);
        })
        .catch((e: unknown) => {
          res.writeHead(502, { "content-type": "text/plain" });
          res.end(`receipt fetch failed: ${e instanceof Error ? e.message : String(e)}`);
        });
      return;
    }
    res.writeHead(404);
    res.end();
  });

  wss.on("connection", (ws) => {
    send(ws, {
      type: "hello",
      protocol: PROTOCOL_VERSION,
      emulator: { build, port: config.port },
      resources: resources.list.map(({ kind, name, arn }) => ({ kind, name, arn })),
    });
    ws.on("message", (raw) => {
      let parsed: unknown;
      try {
        parsed = JSON.parse(raw.toString());
      } catch {
        send(ws, { type: "error", message: "not JSON" });
        return;
      }
      if (!isClientMessage(parsed)) {
        send(ws, { type: "error", message: "unknown message type" });
        return;
      }
      const fail = (e: unknown): void => {
        const msg = e instanceof Error ? e.message : String(e);
        log(`action ${parsed.type} failed: ${msg}`);
        send(ws, { type: "error", message: `${parsed.type}: ${msg}` });
      };
      switch (parsed.type) {
        case "echo":
          send(ws, { type: "echo", payload: parsed.payload, receivedAt: Date.now() });
          return;
        case "move":
          game.move(parsed.dir);
          return;
        case "pickUp":
          void game.pickUp().catch(fail);
          return;
        case "act":
          void game.act().catch(fail);
          return;
        case "settle":
          void game.settle(parsed.patronId).catch(fail);
          return;
        case "drinkWater":
          void game.drinkWater().catch(fail);
          return;
        case "answerOffer":
          void game.answerOffer(parsed.drink).catch(fail);
          return;
        case "happyHour":
          void game.ringHappyHour().catch(fail);
          return;
        case "booth":
          booth = parsed.on;
          log(`booth mode ${booth ? "on" : "off"}`);
          return;
      }
    });
  });

  let ticking = false;
  const interval = setInterval(() => {
    if (ticking) return; // a slow AWS call: skip this tick rather than overlap
    ticking = true;
    game
      .tick()
      .then(async () => {
        if (booth && tick % 5 === 0) await autopilot().catch(() => {});
        if (booth && game.snapshot().closing) {
          nextNightAt ??= Date.now() + 15_000;
          if (Date.now() >= nextNightAt) await startNewNight();
        }
      })
      .catch((e: unknown) => log(`tick failed: ${e instanceof Error ? e.message : String(e)}`))
      .finally(() => {
        ticking = false;
        tick += 1;
        const snap = game.snapshot();
        broadcast({ ...snap, booth: { on: booth, nextNightIn: nextNightAt === null ? null : Math.max(0, Math.ceil((nextNightAt - Date.now()) / 1000)) } });
      });
  }, 1000 / SNAPSHOT_HZ);

  const shutdown = (): void => {
    clearInterval(interval);
    wss.close();
    http.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 1000).unref();
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);

  http.listen(PORT, "127.0.0.1", () => {
    log(`listening on http://127.0.0.1:${PORT} (ws://127.0.0.1:${PORT}/ws), seed ${seed}`);
  });
}

main().catch((e: unknown) => {
  process.stderr.write(`fatal: ${e instanceof Error ? e.stack ?? e.message : String(e)}\n`);
  process.exit(1);
});
