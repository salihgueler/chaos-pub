/**
 * Chaos mechanics (PRD 6.4, 6.5) against a private emulator with a fake clock:
 * offers and BAC, the slump, water, and the three drunk effects forced through
 * the seeded RNG by searching for a seed that produces them. Each effect is
 * asserted by what it does to the queue and the tab, not just by its toast.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Drink, GameEvent } from "@chaos-pub/shared";
import { startEmulator, type RunningEmulator } from "./emulator-harness.js";
import { createClients, resolveEmulator, type AwsClients } from "../src/emulator.js";
import { bootstrap, type Resources } from "../src/bootstrap.js";
import { PubAws } from "../src/pubAws.js";
import { Game } from "../src/game.js";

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
  // Each rig starts at a different millisecond so the per-night nonce differs:
  // otherwise two games with the same seed send identical bodies and FIFO
  // content-based deduplication (which works on 1.0.54) swallows the second.
  ms = 2_000_000 + (rigSeq += 1) * 7_919;
  now = (): number => this.ms;
  advance(seconds: number): void {
    this.ms += seconds * 1000;
  }
}

interface Rig {
  readonly game: Game;
  readonly clock: FakeClock;
  readonly events: GameEvent[];
  readonly has: (kind: GameEvent["kind"]) => boolean;
  readonly firstPatron: () => string;
}

/** Visible AND in-flight leftovers from the previous test: drain, wait a timeout, drain again. */
async function clearQueue(): Promise<void> {
  await pub.drainWalkouts(); // a walkout from an earlier test would match this test's patron ids
  await pub.drainOrders();
  if ((await pub.queueDepth()).inFlight > 0) {
    await new Promise((res) => setTimeout(res, 8600));
    await pub.drainOrders();
  }
}

async function rig(seed: number): Promise<Rig> {
  await clearQueue();
  const clock = new FakeClock();
  const events: GameEvent[] = [];
  const game = new Game(pub, { seed, now: clock.now, emit: (e) => events.push(e) });
  for (let i = 0; i < 20 && !events.some((e) => e.kind === "arrived"); i++) {
    clock.advance(1);
    await game.tick();
  }
  return {
    game,
    clock,
    events,
    has: (kind) => events.some((e) => e.kind === kind),
    firstPatron: () => events.find((e) => e.kind === "arrived")?.patronId ?? "",
  };
}

/** Half-second ticks until the predicate holds or `max` ticks pass. */
async function tickUntil(r: Rig, pred: () => boolean, max = 12): Promise<boolean> {
  for (let i = 0; i < max && !pred(); i++) {
    r.clock.advance(0.5);
    await r.game.tick();
  }
  return pred();
}

/**
 * D38: walk to the patron, wait for their ticket to reach the bar (the intake pulls it
 * off the queue), pick it up. Returns false when no ticket for them showed up.
 */
async function pickUpFor(r: Rig, patronId: string): Promise<boolean> {
  const seat = r.game.snapshot().patrons.find((p) => p.id === patronId)?.seat;
  if (seat === undefined) return false;
  r.game.walkTo(seat);
  r.clock.advance(2); // the walk is at most 4 steps of 0.8 s
  await r.game.tick();
  if (!(await tickUntil(r, () => r.game.snapshot().rail.some((k) => k.patronId === patronId) || r.game.snapshot().ticket?.patronId === patronId, 6))) return false;
  if (r.game.snapshot().ticket?.patronId !== patronId) await r.game.pickUp();
  return r.game.snapshot().ticket?.patronId === patronId;
}

/** Enter in front of the patron whose ticket is in hand, then wait out the pour and hand-over. */
async function serveInHand(r: Rig): Promise<void> {
  await r.game.act();
  await tickUntil(r, () => r.game.snapshot().bartender.action === "idle", 12);
}

/** Serve whatever is waiting once: pick up the first ticket on the bar, pour, hand over. Returns true if a serve attempt happened. */
async function serveOnce(r: Rig): Promise<boolean> {
  const snap = r.game.snapshot();
  const target = snap.ticket?.patronId ?? snap.rail[0]?.patronId;
  if (!target) {
    r.clock.advance(0.5);
    await r.game.tick();
    return false;
  }
  if (!(await pickUpFor(r, target))) return false;
  await serveInHand(r);
  return true;
}

/** Push BAC into a band by answering offers with wine; offers need a served patron first. */
async function getDrunkTo(r: Rig, target: number, drink: Drink = "wine"): Promise<void> {
  for (let guard = 0; guard < 80 && r.game.snapshot().bartender.bac < target; guard++) {
    const snap = r.game.snapshot();
    if (snap.offer) {
      await r.game.answerOffer(drink);
      continue;
    }
    if (snap.patrons.some((p) => p.bubble) && !snap.bartender.slumped) await serveOnce(r);
    r.clock.advance(1);
    await r.game.tick();
  }
}

describe("offers and BAC", () => {
  it("a patron offers one for yourself after the first serve, and answering changes BAC by the drink's effect", async () => {
    const r = await rig(42);
    r.clock.advance(3);
    await r.game.tick();
    await serveOnce(r);
    for (let i = 0; i < 40 && !r.game.snapshot().offer; i++) {
      r.clock.advance(1);
      await r.game.tick();
    }
    const offer = r.game.snapshot().offer;
    expect(offer).not.toBeNull();
    expect(r.has("offer")).toBe(true);
    await r.game.answerOffer("beer");
    expect(r.game.snapshot().bartender.bac).toBe(15);
    expect(r.game.snapshot().offer).toBeNull();
    expect(r.has("drank")).toBe(true);
    // Water brings it back down and fires the sigh beat once.
    await r.game.drinkWater();
    r.clock.advance(2.5);
    await r.game.tick();
    expect(r.game.snapshot().bartender.bac).toBe(0);
    expect(r.events.filter((e) => e.kind === "water").at(-1)?.text).toContain("sigh");
    // No offer open: 1-4 does nothing but say so.
    await r.game.answerOffer("wine");
    expect(r.game.snapshot().bartender.bac).toBe(0);
  }, 30_000);

  it("BAC decays by 1 point every 4 seconds", async () => {
    const r = await rig(42);
    r.clock.advance(3);
    await r.game.tick();
    await serveOnce(r);
    for (let i = 0; i < 40 && !r.game.snapshot().offer; i++) {
      r.clock.advance(1);
      await r.game.tick();
    }
    await r.game.answerOffer("wine");
    const start = r.game.snapshot().bartender.bac;
    expect(start).toBe(25);
    for (let i = 0; i < 40; i++) {
      r.clock.advance(0.1);
      await r.game.tick();
    }
    // 4 seconds of ticks at 0.1 s each is 40 ticks of 0.025 = 1 point.
    expect(r.game.snapshot().bartender.bac).toBe(24);
  }, 30_000);
});

describe("wasted: the slump", () => {
  it("at BAC 85 the bartender slumps for 8 seconds, actions are refused, then comes round at 70 with a hiccup", async () => {
    const r = await rig(42);
    r.clock.advance(3);
    await r.game.tick();
    await getDrunkTo(r, 85);
    const snap = r.game.snapshot();
    expect(snap.bartender.slumped).toBe(true);
    expect(snap.bartender.band).toBe("wasted");
    expect(r.has("slump")).toBe(true);
    await r.game.pickUp();
    expect(r.events.at(-1)?.text).toBe("...zzz");
    expect(r.game.snapshot().ticket).toBeNull();
    r.clock.advance(8.5);
    await r.game.tick();
    const after = r.game.snapshot();
    expect(after.bartender.slumped).toBe(false);
    expect(after.bartender.bac).toBeLessThanOrEqual(70);
    expect(r.events.find((e) => e.kind === "wake")?.text).toMatch(/\*hic\* \.\.\.\d+ orders\?/);
  }, 60_000);
});

describe("drunk effects, each forced once through the test seam and judged by the queue and the tab", () => {
  const VIS_MS = 8600;

  /** Get the first patron's first order into the bartender's hand (walk there, wait for the ticket, pick up). */
  async function firstTicket(r: Rig): Promise<string> {
    r.clock.advance(3);
    await r.game.tick();
    const patronId = r.firstPatron();
    expect(await pickUpFor(r, patronId)).toBe(true);
    return patronId;
  }

  /**
   * The same message comes back (at once when the game could return it, after the
   * timeout otherwise): the intake puts it on the bar, we pick it up again.
   */
  async function pickUpAgain(r: Rig, patronId: string): Promise<void> {
    await new Promise((res) => setTimeout(res, r.game.observations().visibilityReturn === true ? 400 : VIS_MS));
    expect(await pickUpFor(r, patronId)).toBe(true);
  }

  it("wrong drink: the patron refuses, nothing is charged, and the same order comes back after the timeout", async () => {
    const r = await rig(101);
    const patronId = await firstTicket(r);
    const wanted = r.game.snapshot().ticket?.drink;
    r.game.forceNextChaos = "wrongDrink";
    await serveInHand(r);
    expect(r.has("wrongDrink")).toBe(true);
    expect(r.has("served")).toBe(false);
    expect((await pub.readTab(patronId))?.drinks).toBe(0);
    expect(r.game.snapshot().ticket).toBeNull();
    // The game asked SQS for the order back. 1.0.265 honours ChangeMessageVisibility 0
    // (the message is visible again at once); 1.0.54 answers NotImplemented and the
    // order stays in flight until the timeout. Either way it is still on the queue.
    const depth = await pub.queueDepth();
    const atOnce = r.game.observations().visibilityReturn === true;
    process.stdout.write(`[chaos] refused drink back ${atOnce ? "at once (ChangeMessageVisibility works)" : "after the timeout (ChangeMessageVisibility NotImplemented)"}\n`);
    expect(depth.visible + depth.inFlight).toBeGreaterThanOrEqual(1);
    if (!atOnce) expect(depth.inFlight).toBeGreaterThanOrEqual(1);
    await pickUpAgain(r, patronId);
    const back = r.game.snapshot().ticket;
    expect(back?.patronId).toBe(patronId);
    expect(back?.drink).toBe(wanted);
    expect(back?.receiveCount).toBe(2);
    expect(r.has("redelivered")).toBe(true);
    // Served correctly this time: charged once.
    await serveInHand(r);
    expect((await pub.readTab(patronId))?.drinks).toBe(1);
  }, 30_000);

  it("drop: breakage is charged to the till, a spill appears, the order was never deleted and comes back", async () => {
    const r = await rig(102);
    const patronId = await firstTicket(r);
    r.game.forceNextChaos = "drop";
    await serveInHand(r);
    const snap = r.game.snapshot();
    expect(r.has("dropped")).toBe(true);
    expect(snap.metrics.spills).toBe(1);
    expect(snap.spills).toHaveLength(1);
    expect(snap.ticket).toBeNull();
    expect((await pub.readTab(patronId))?.drinks).toBe(0);
    await pickUpAgain(r, patronId);
    expect(r.game.snapshot().ticket?.receiveCount).toBe(2);
    // Spills fade after 25 seconds of game time.
    r.clock.advance(26);
    await r.game.tick();
    expect(r.game.snapshot().spills).toHaveLength(0);
  }, 30_000);

  it("forget to delete: served and charged once; the redelivery is refused by the tab's condition (tab protected)", async () => {
    const r = await rig(103);
    const patronId = await firstTicket(r);
    r.game.forceNextChaos = "forget";
    await serveInHand(r);
    expect(r.has("served")).toBe(true);
    expect(r.has("forgot")).toBe(true);
    const tab1 = await pub.readTab(patronId);
    expect(tab1?.drinks).toBe(1);
    expect((await pub.queueDepth()).inFlight).toBeGreaterThanOrEqual(1);
    await pickUpAgain(r, patronId);
    const back = r.game.snapshot().ticket;
    expect(back?.patronId).toBe(patronId);
    expect(back?.receiveCount).toBe(2);
    await serveInHand(r);
    expect(r.has("tabProtected")).toBe(true);
    const tab2 = await pub.readTab(patronId);
    expect(tab2?.drinks).toBe(1);
    expect(tab2?.owed).toBe(tab1?.owed);
    // This time the message was deleted: the queue is quiet.
    await new Promise((res) => setTimeout(res, 500));
    expect(await pub.takeOrder(0)).toBeNull();
  }, 30_000);

  it("the odds hold over many sober serves: no chaos at BAC 0", async () => {
    const r = await rig(104);
    r.clock.advance(3);
    await r.game.tick();
    for (let i = 0; i < 40; i++) {
      await serveOnce(r);
      r.clock.advance(1);
      await r.game.tick();
    }
    expect(r.has("dropped")).toBe(false);
    expect(r.has("wrongDrink")).toBe(false);
    expect(r.has("forgot")).toBe(false);
  }, 30_000);
});
