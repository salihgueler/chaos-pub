/**
 * Milestone 4 against a private emulator: happy hour through the game, the polaroid
 * wall, CloudWatch as the scoreboard and the inspector (fidelity 9), and closing time.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { GameEvent } from "@chaos-pub/shared";
import { startEmulator, type RunningEmulator } from "./emulator-harness.js";
import { createClients, resolveEmulator, type AwsClients } from "../src/emulator.js";
import { bootstrap, type Resources } from "../src/bootstrap.js";
import { PubAws } from "../src/pubAws.js";
import { Game } from "../src/game.js";
import { NIGHT } from "../src/sim/night.js";

let emulator: RunningEmulator;
let aws: AwsClients;
let resources: Resources;
let pub: PubAws;

beforeAll(async () => {
  emulator = await startEmulator();
  aws = createClients(resolveEmulator({ EMULATOR_PORT: String(emulator.port), EMULATOR_HOME: emulator.home }));
  resources = await bootstrap(aws);
  pub = new PubAws(aws, resources.ordersQueueUrl, resources.announcementsQueueUrl, resources.walkoutsQueueUrl);
}, 30_000);

afterAll(async () => {
  await emulator.stop();
});

let rigSeq = 0;
class FakeClock {
  ms = 3_000_000 + (rigSeq += 1) * 7_919;
  now = (): number => this.ms;
  advance(seconds: number): void {
    this.ms += seconds * 1000;
  }
}

async function freshGame(seed: number): Promise<{ game: Game; clock: FakeClock; events: GameEvent[] }> {
  await pub.drainWalkouts(); // a walkout from an earlier test would match this test's patron ids
  await pub.drainOrders();
  const clock = new FakeClock();
  const events: GameEvent[] = [];
  const game = new Game(pub, { seed, now: clock.now, emit: (e) => events.push(e), emulatorBuild: "test-build" });
  for (let i = 0; i < 20 && !events.some((e) => e.kind === "arrived"); i++) {
    clock.advance(1);
    await game.tick();
  }
  return { game, clock, events };
}

async function serveWhateverIsWaiting(game: Game, clock: FakeClock): Promise<void> {
  await game.takeOrder(0);
  if (!game.snapshot().ticket) return;
  await game.serve();
  for (let i = 0; i < 12 && game.snapshot().bartender.action !== "idle"; i++) {
    clock.advance(0.5);
    await game.tick();
  }
}

describe("behaviour 9: CloudWatch", () => {
  it("GetMetricStatistics returns what PutMetricData sent, and the walkouts alarm goes to ALARM above 3", async () => {
    await pub.putMetrics({ DrinksServed: 4, Walkouts: 5 });
    await new Promise((r) => setTimeout(r, 1500));
    const sums = await pub.lastMinuteSums(["DrinksServed", "Walkouts"]);
    expect(sums.DrinksServed).toBeGreaterThanOrEqual(4);
    expect(sums.Walkouts).toBeGreaterThanOrEqual(5);
    const alarm = await pub.alarmState();
    expect(alarm.state).toBe("ALARM");
    expect(alarm.reason).toContain("Threshold Crossed");
    process.stdout.write(`[fidelity 9] alarm ${alarm.state}: ${alarm.reason.slice(0, 80)}\n`);
  }, 15_000);
});

describe("happy hour", () => {
  it("H puts a free round in every seated patron's group through the announcements queue, halves beer and wine, and runs out after a pub hour", async () => {
    const { game, clock, events } = await freshGame(42);
    // Seat a few patrons and serve one order so the night is under way.
    for (let i = 0; i < 10; i++) {
      clock.advance(3);
      await game.tick();
    }
    await serveWhateverIsWaiting(game, clock);
    await pub.drainOrders(); // clear ordinary orders so the free round is what we take next
    const seated = game.snapshot().patrons.filter((p) => p.mood !== "leaving");
    expect(seated.length).toBeGreaterThan(0);

    await game.ringHappyHour();
    const snap = game.snapshot();
    expect(snap.happyHour.active).toBe(true);
    expect(snap.happyHour.used).toBe(true);
    expect(snap.happyHour.path).toBe("fallback-fanout");
    expect(snap.happyHour.delivered).toBe(seated.length);
    expect(events.some((e) => e.kind === "happyHour")).toBe(true);

    // The free rounds are on the FIFO queue, one per patron, orderNo 0, and cost nothing.
    const groups = new Set<string>();
    for (let i = 0; i < seated.length; i++) {
      await game.takeOrder(0);
      const t = game.snapshot().ticket;
      expect(t).not.toBeNull();
      if (!t) break;
      groups.add(t.patronId);
      const before = (await pub.readTab(t.patronId))?.owed ?? 0;
      await game.serve();
      for (let k = 0; k < 12 && game.snapshot().bartender.action !== "idle"; k++) {
        clock.advance(0.5);
        await game.tick();
      }
      expect((await pub.readTab(t.patronId))?.owed).toBe(before);
    }
    expect(groups.size).toBe(seated.length);

    // Ringing twice is refused.
    await game.ringHappyHour();
    expect(events.filter((e) => e.kind === "happyHour").length).toBe(1);
    expect(events.at(-1)?.text).toContain("already");

    // An hour of pub time later (30 real seconds) it ends.
    clock.advance(31);
    await game.tick();
    expect(game.snapshot().happyHour.active).toBe(false);
  }, 60_000);
});

describe("the polaroid wall", () => {
  it("shows the newest receipts with patron, drink, price and BAC, marks a corrected one, and the receipt route returns the bytes", async () => {
    const { game, clock } = await freshGame(43);
    clock.advance(3);
    await game.tick();
    await serveWhateverIsWaiting(game, clock);
    const patronId = game.snapshot().patrons[0]?.id ?? "";
    // Force a correction on the first receipt.
    await pub.writeReceipt(patronId, 1, "beer", 5.5, 0, "corrected");
    clock.advance(4);
    await game.tick(); // wall refreshes every 3 s
    const wall = game.snapshot().wall;
    expect(wall.length).toBeGreaterThanOrEqual(1);
    const frame = wall.find((f) => f.patronId === patronId);
    expect(frame).toBeDefined();
    expect(frame?.patronName).not.toBe(patronId);
    expect(frame?.corrected).toBe(true);
    expect(frame?.href).toBe(`/receipt?key=${encodeURIComponent(frame?.key ?? "")}`);
    const fetched = await pub.fetchReceipt(frame?.key ?? "");
    expect(fetched.body.toString("utf8")).toContain("corrected");
    expect(fetched.presignedUrl).toContain(frame?.key ?? "nope");
  }, 30_000);
});

describe("closing time", () => {
  it("at 02:00 the queue is drained by receive-and-delete, open tabs settle, the summary and fidelity report are produced", async () => {
    const { game, clock, events } = await freshGame(7);
    // Run the night on autopilot until 5 seconds before close, leaving some orders unserved.
    for (let s = 0; game.elapsedSeconds() < NIGHT.realSeconds - 5; s++) {
      clock.advance(1);
      await game.tick();
      const snap = game.snapshot();
      if (s % 2 === 0 && !snap.bartender.slumped) await serveWhateverIsWaiting(game, clock);
      for (const p of snap.patrons) if (p.wantsToPay) await game.settle(p.id);
    }
    const before = game.snapshot();
    expect(before.nightOver).toBe(false);
    clock.advance(6);
    await game.tick();
    const after = game.snapshot();
    expect(after.nightOver).toBe(true);
    expect(after.closing).not.toBeNull();
    const c = after.closing;
    if (!c) return;
    expect(events.some((e) => e.kind === "closing")).toBe(true);
    expect(c.till).toBeGreaterThan(0);
    expect(c.till).toBeGreaterThanOrEqual(before.till); // open tabs settled at closing
    expect(c.breakages).toBe(after.metrics.spills * 2);
    expect(c.leftWithoutPaying).toBe(after.metrics.walkouts);
    expect(c.receiptsOnWall).toBeGreaterThan(0);
    expect(c.score).toBeCloseTo(c.till - c.breakages + (c.walkouts === 0 ? 20 : 0), 2);
    // Queue is empty after the drain.
    expect(await pub.takeOrder(0)).toBeNull();
    // Fidelity report: ten items, build name, verdicts for the known ones.
    expect(c.fidelity.total).toBe(10);
    expect(c.fidelity.build).toBe("test-build");
    const byId = new Map(c.fidelity.items.map((i) => [i.id, i.verdict]));
    expect(byId.get(5)).toBe("differs");
    expect(byId.get(7)).toBe("differs");
    expect(byId.get(10)).toBe("not-implemented");
    expect(byId.get(9)).toBe("matches");
    expect(c.fidelity.matched).toBe(7);
    process.stdout.write(`[closing seed 7] till £${c.till.toFixed(2)}, drained ${c.drained}, settled at close ${c.openTabsSettled}, fidelity ${c.fidelity.matched}/${c.fidelity.total}\n`);
  }, 120_000);
});
