/**
 * Milestone 4 against a private emulator: happy hour through the game, the polaroid
 * wall, CloudWatch as the scoreboard and the inspector (fidelity 9), and closing time.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { GameEvent, TicketState } from "@chaos-pub/shared";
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

/**
 * D38: the intake puts received orders on the bar; serve the first one the way a player
 * would: walk to that stool, Space, Enter, wait out the pour. Returns the patron served,
 * or null when nothing was on the bar.
 */
async function serveWhateverIsWaiting(game: Game, clock: FakeClock, beforeAct?: (k: TicketState) => Promise<void>): Promise<TicketState | null> {
  clock.advance(0.5);
  await game.tick(); // intake
  const snap = game.snapshot();
  const k = snap.ticket ?? snap.rail[0];
  if (!k) return null;
  game.walkTo(k.seat);
  for (let i = 0; i < 6 && game.snapshot().bartender.walking; i++) {
    clock.advance(0.5);
    await game.tick();
  }
  if (!game.snapshot().ticket) await game.pickUp();
  if (game.snapshot().ticket?.patronId !== k.patronId) return null;
  if (beforeAct) await beforeAct(k);
  await game.act();
  for (let i = 0; i < 12 && game.snapshot().bartender.action !== "idle"; i++) {
    clock.advance(0.5);
    await game.tick();
  }
  return k;
}

describe("behaviour 9: CloudWatch", () => {
  it("GetMetricStatistics returns what PutMetricData sent, and the walkouts alarm goes to ALARM above 3", async () => {
    await pub.putMetrics({ DrinksServed: 4, Walkouts: 5 });
    await new Promise((r) => setTimeout(r, 1500));
    const sums = await pub.lastMinuteSums(["DrinksServed", "Walkouts"]);
    expect(sums.DrinksServed).toBeGreaterThanOrEqual(4);
    expect(sums.Walkouts).toBeGreaterThanOrEqual(5);
    // The alarm evaluates on its own clock (one run in forty still read INSUFFICIENT_DATA
    // at 1.5 s on 1.0.265, like AWS before its first evaluation), so poll for up to 10 s.
    let alarm = await pub.alarmState();
    for (let i = 0; i < 17 && alarm.state !== "ALARM"; i++) {
      await new Promise((r) => setTimeout(r, 500));
      alarm = await pub.alarmState();
    }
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
    // Clear ordinary orders so the free round is what reaches the bar next: serve what is
    // already on the bar (received, so a drain cannot see it), then drain the queue.
    for (let i = 0; i < 6 && (game.snapshot().rail.length > 0 || game.snapshot().ticket); i++) await serveWhateverIsWaiting(game, clock);
    await pub.drainOrders();
    const seated = game.snapshot().patrons.filter((p) => p.mood !== "leaving");
    expect(seated.length).toBeGreaterThan(0);

    await game.ringHappyHour();
    const snap = game.snapshot();
    expect(snap.happyHour.active).toBe(true);
    expect(snap.happyHour.used).toBe(true);
    // 1.0.54: the rule delivered to the standard queue and the game fanned out. 1.0.265:
    // the rule delivered nothing and the game sent the round itself (D39). Both give
    // every seated patron a free drink.
    expect(["fallback-fanout", "direct"]).toContain(snap.happyHour.path);
    process.stdout.write(`[happy hour] path ${snap.happyHour.path}, ${snap.happyHour.delivered} free rounds\n`);
    expect(snap.happyHour.delivered).toBe(seated.length);
    expect(events.some((e) => e.kind === "happyHour")).toBe(true);

    // The free rounds are on the FIFO queue, one per patron, orderNo 0, and cost nothing.
    // Patrons keep ordering as the clock runs, so ordinary tickets are served along the way;
    // only the orderNo 0 tickets are the free round, and those must leave the tab unchanged.
    const groups = new Set<string>();
    for (let i = 0; i < seated.length * 8 && groups.size < seated.length; i++) {
      let owedBefore = 0;
      const served = await serveWhateverIsWaiting(game, clock, async (k) => {
        owedBefore = (await pub.readTab(k.patronId))?.owed ?? 0;
      });
      // Nothing on the bar: a ticket may have gone cold in game time while SQS still holds
      // it in flight in real time. Give the queue a real second to catch up.
      if (!served) await new Promise((res) => setTimeout(res, 1000));
      if (!served || served.orderNo !== 0) continue;
      expect((await pub.readTab(served.patronId))?.owed).toBe(owedBefore);
      groups.add(served.patronId);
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
    // Verdicts for 5, 7 and 10 follow what the night exercised (D39): a quiet night that
    // never reached a fourth receive, never rang happy hour, or never refused a drink
    // reports those as unverified rather than guessing.
    const byId = new Map(c.fidelity.items.map((i) => [i.id, i.verdict]));
    const seen = game.observations();
    expect(byId.get(5)).toBe(seen.redriveApplied === null ? "unverified" : seen.redriveApplied ? "matches" : "differs");
    expect(byId.get(7)).toBe(seen.ruleDelivered === null ? "unverified" : "differs");
    expect(byId.get(10)).toBe(seen.purgeQueue && seen.visibilityReturn !== false ? "matches" : "not-implemented");
    expect(byId.get(9)).toBe("matches");
    expect(["purge", "receive-and-delete"]).toContain(c.drainedBy);
    expect(c.fidelity.matched).toBeGreaterThanOrEqual(6);
    process.stdout.write(`[closing seed 7] till £${c.till.toFixed(2)}, drained ${c.drained} by ${c.drainedBy}, settled at close ${c.openTabsSettled}, fidelity ${c.fidelity.matched}/${c.fidelity.total}; observed ${JSON.stringify(seen)}\n`);
  }, 120_000);
});
