/**
 * Back office entry point: connect to the emulator, bootstrap, serve /health and
 * the WebSocket. Milestone 1 sends `hello` on connect, echoes `echo` messages, and
 * streams an empty-bar snapshot at 10 Hz so the front of house has a clock to show.
 */
import { createServer } from "node:http";
import { WebSocketServer, type WebSocket } from "ws";
import {
  PROTOCOL_VERSION,
  isClientMessage,
  type ServerMessage,
  type Snapshot,
} from "@chaos-pub/shared";
import { createClients, emulatorBuild, installHint, resolveEmulator, EmulatorNotRunningError } from "./emulator.js";
import { bootstrap, type Resources } from "./bootstrap.js";

const PORT = Number.parseInt(process.env.PUB_SERVER_PORT ?? "8787", 10);
const SNAPSHOT_HZ = 10;
const NIGHT_SECONDS = 240; // D4, D11: 4 real minutes for 18:00 to 02:00
const PUB_MINUTES = 480;

function log(line: string): void {
  process.stdout.write(`[server] ${line}\n`);
}

function emptySnapshot(tick: number, startedAt: number, seed: number): Snapshot {
  const elapsed = Math.min((Date.now() - startedAt) / 1000, NIGHT_SECONDS);
  return {
    type: "snapshot",
    tick,
    clockMinutes: Math.floor((elapsed / NIGHT_SECONDS) * PUB_MINUTES),
    nightSeed: seed,
    till: 0,
    bartender: { bac: 0, band: "sober", holding: null, slumped: false },
    patrons: [],
    ticket: null,
    queueDepth: 0,
    queueInFlight: 0,
    happyHour: false,
    metrics: { drinksServed: 0, redeliveries: 0, spills: 0, walkouts: 0, tabsSettled: 0 },
  };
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

  const seed = Number.parseInt(process.env.PUB_SEED ?? String(Date.now() % 100_000), 10);
  const startedAt = Date.now();
  let tick = 0;

  const http = createServer((req, res) => {
    if (req.url === "/health") {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ ok: true, emulator: build, tick, resources: resources.list.length }));
      return;
    }
    res.writeHead(404);
    res.end();
  });
  const wss = new WebSocketServer({ server: http, path: "/ws" });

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
      if (parsed.type === "echo") {
        send(ws, { type: "echo", payload: parsed.payload, receivedAt: Date.now() });
        return;
      }
      // Player actions arrive in milestone 2; acknowledge the shape for now.
      send(ws, { type: "error", message: `${parsed.type} is not wired yet (milestone 2)` });
    });
  });

  const interval = setInterval(() => {
    tick += 1;
    const snapshot = emptySnapshot(tick, startedAt, seed);
    for (const client of wss.clients) send(client, snapshot);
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
