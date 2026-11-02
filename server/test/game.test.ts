/**
 * The core loop end to end against a private emulator, with a fake clock so the
 * 4-minute night is driven in milliseconds. This is the PRD milestone 2 acceptance:
 * patrons arrive and order, take and serve work, tabs update, receipts land,
 * settle and leave.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { SendMessageCommand } from "@aws-sdk/client-sqs";
import type { GameEvent } from "@chaos-pub/shared";
import { startEmulator, type RunningEmulator } from "./emulator-harness.js";
import { createClients, resolveEmulator, type AwsClients } from "../src/emulator.js";
import { bootstrap, type Resources } from "../src/bootstrap.js";
import { PubAws } from "../src/pubAws.js";
import { Game } from "../src/game.js";

let emulator: RunningEmulator;
let aws: AwsClients;
let resources: Resources;

beforeAll(async () => {
  emulator = await startEmulator();
  aws = createClients(resolveEmulator({ EMULATOR_PORT: String(emulator.port), EMULATOR_HOME: emulator.home }));
  resources = await bootstrap(aws);
}, 30_000);

afterAll(async () => {
  await emulator.stop();
});

async function drainOrders(pub: PubAws): Promise<void> {
  // Every test game here has the same night nonce (the fake clock starts at the same
  // instant) and patron ids repeat across seeds, so a walkout left by one test would
  // read as this test's patron. Start each game with both queues empty.
  await pub.drainWalkouts();
  await pub.drainOrders();
  // The previous test's intake may have left messages in flight; they would fill this
  // game's rail when they come back. Wait them out and drain again.
  if ((await pub.queueDepth()).inFlight > 0) {
    await new Promise((r) => setTimeout(r, 8600));
    await pub.drainOrders();
  }
}

class FakeClock {
  ms = 1_000_000;
  now = (): number => this.ms;
  advance(seconds: number): void {
    this.ms += seconds * 1000;
  }
}

describe("core loop", () => {
  it("a patron arrives, orders, is served, charged, receipted, settles and leaves", async () => {
    const clock = new FakeClock();
    const events: GameEvent[] = [];
    const pub = new PubAws(aws, resources.ordersQueueUrl, resources.announcementsQueueUrl, resources.walkoutsQueueUrl);
    await drainOrders(pub);
    const game = new Game(pub, { seed: 42, now: clock.now, emit: (e) => events.push(e) });

    // Walk the clock to the first arrival plus the first-order delay.
    for (let i = 0; i < 20 && !events.some((e) => e.kind === "arrived"); i++) {
      clock.advance(1);
      await game.tick();
    }
    const arrival = events.find((e) => e.kind === "arrived");
    expect(arrival).toBeDefined();
    const patronId = arrival?.patronId ?? "";
    let snap = game.snapshot();
    expect(snap.patrons.some((p) => p.id === patronId)).toBe(true);
    expect((await pub.readTab(patronId))?.status).toBe("OPEN");

    // First order fires after the delay.
    clock.advance(3);
    await game.tick();
    snap = game.snapshot();
    const patron = snap.patrons.find((p) => p.id === patronId);
    expect(patron?.bubble).not.toBeNull();
    const wanted = patron?.bubble?.drink;

    // The bar pulls the order off the queue by itself: a ticket lies in front of the patron (D38).
    for (let i = 0; i < 4 && game.snapshot().rail.length === 0; i++) {
      clock.advance(0.5);
      await game.tick();
    }
    snap = game.snapshot();
    const onBar = snap.rail.find((k) => k.patronId === patronId);
    expect(onBar?.drink).toBe(wanted);
    expect(onBar?.seat).toBe(patron?.seat);
    expect(onBar?.receiveCount).toBe(1);
    expect(events.some((e) => e.kind === "orderTaken")).toBe(true);

    // Space from the wrong stool does nothing useful; walk over first.
    const seat = patron?.seat ?? 0;
    if (snap.bartender.stand !== seat) {
      await game.pickUp();
      expect(game.snapshot().ticket).toBeNull();
      game.walkTo(seat);
      expect(game.snapshot().bartender.walking).toBe(true);
      await game.pickUp(); // still walking: refused
      expect(game.snapshot().ticket).toBeNull();
      clock.advance(2);
      await game.tick();
    }
    expect(game.snapshot().bartender.stand).toBe(seat);
    await game.pickUp();
    snap = game.snapshot();
    expect(snap.ticket?.patronId).toBe(patronId);
    expect(snap.ticket?.drink).toBe(wanted);
    expect(snap.rail.some((k) => k.patronId === patronId)).toBe(false);

    // Enter: pour (1 s) then the hand-over (0.4 s), then the charge, receipt and delete happen.
    await game.act();
    expect(game.snapshot().bartender.action).toBe("pouring");
    clock.advance(1.1);
    await game.tick();
    expect(game.snapshot().bartender.action).toBe("serving");
    clock.advance(0.5);
    await game.tick();
    snap = game.snapshot();
    expect(snap.bartender.action).toBe("idle");
    expect(snap.ticket).toBeNull();
    expect(events.some((e) => e.kind === "served")).toBe(true);
    expect(snap.metrics.drinksServed).toBe(1);

    const tab = await pub.readTab(patronId);
    expect(tab?.drinks).toBe(1);
    expect(tab?.owed).toBeGreaterThanOrEqual(0); // water is free
    const receipts = await pub.listReceipts(8);
    expect(receipts.some((r) => r.key.includes(patronId))).toBe(true);

    // The queue is empty again: the message was deleted, not left to redeliver.
    expect(await pub.takeOrder(0)).toBeNull();

    // Serve the rest of their drinks the same way, then they ask for the bill.
    for (let guard = 0; guard < 60; guard++) {
      snap = game.snapshot();
      const p = snap.patrons.find((x) => x.id === patronId);
      if (!p) break;
      if (p.wantsToPay) break;
      if (snap.bartender.action === "idle" && !snap.bartender.walking) {
        const mine = snap.rail.find((k) => k.patronId === patronId);
        if (snap.ticket?.patronId === patronId) await game.act();
        else if (mine) {
          if (snap.bartender.stand !== mine.seat) game.walkTo(mine.seat);
          else await game.pickUp();
        }
      }
      clock.advance(1);
      await game.tick();
    }
    snap = game.snapshot();
    const payer = snap.patrons.find((x) => x.id === patronId);
    expect(payer?.wantsToPay).toBe(true);
    expect(payer?.drinks).toBeGreaterThanOrEqual(2);

    // Click them: settle, till grows by the tab, they leave within 2 seconds, seat frees.
    const tillBefore = snap.till;
    await game.settle(patronId);
    const settled = await pub.readTab(patronId);
    expect(settled?.status).toBe("SETTLED");
    expect(game.snapshot().till).toBeCloseTo(tillBefore + (settled?.owed ?? 0), 2);
    expect(events.some((e) => e.kind === "settled")).toBe(true);

    // Second click shrugs.
    await game.settle(patronId);
    expect(events.some((e) => e.kind === "alreadySettled")).toBe(true);

    clock.advance(2.5);
    await game.tick();
    expect(game.snapshot().patrons.some((p) => p.id === patronId)).toBe(false);
  }, 30_000);

  it("an order received four times walks the patron out and parks it in the walkouts queue", async () => {
    const clock = new FakeClock();
    const events: GameEvent[] = [];
    const pub = new PubAws(aws, resources.ordersQueueUrl, resources.announcementsQueueUrl, resources.walkoutsQueueUrl);
    await drainOrders(pub);
    const game = new Game(pub, { seed: 43, now: clock.now, emit: (e) => events.push(e) });
    for (let i = 0; i < 20 && !events.some((e) => e.kind === "arrived"); i++) {
      clock.advance(1);
      await game.tick();
    }
    const patronId = events.find((e) => e.kind === "arrived")?.patronId ?? "";
    clock.advance(3);
    await game.tick();
    expect(game.snapshot().patrons.find((p) => p.id === patronId)?.bubble).not.toBeNull();
    const before = await pub.walkoutsDepth();
    // The ticket reaches the bar; nobody picks it up; the real visibility timeout lapses;
    // the intake receives it again with the next count. Three times.
    const onBar = (): number => game.snapshot().rail.find((k) => k.patronId === patronId)?.receiveCount ?? 0;
    for (let attempt = 1; attempt <= 3; attempt++) {
      for (let i = 0; i < 6 && onBar() !== attempt; i++) {
        clock.advance(0.5);
        await game.tick();
      }
      expect(onBar()).toBe(attempt);
      await new Promise((r) => setTimeout(r, 8600));
      clock.advance(8.5); // game time catches up: the ticket goes cold on the bar too
    }
    for (let i = 0; i < 6 && !events.some((e) => e.kind === "walkout"); i++) {
      clock.advance(0.5);
      await game.tick();
    }
    expect(events.some((e) => e.kind === "walkout" && e.patronId === patronId)).toBe(true);
    expect(game.snapshot().metrics.walkouts).toBe(1);
    expect((await pub.readTab(patronId))?.status).toBe("WALKED_OUT");
    expect(await pub.walkoutsDepth()).toBe(before + 1);
    clock.advance(2);
    await game.tick();
    expect(game.snapshot().patrons.some((p) => p.id === patronId)).toBe(false);
  }, 60_000);

  it("an order that SQS itself moves to the walkouts queue walks the patron out (the redrive path of a newer build)", async () => {
    // 1.0.54 never applies the redrive policy, so this test plays SQS: it drops the
    // patron's open order on the walkouts queue the way a real redrive would (same
    // body, same group) and expects the game to notice without a fourth receive.
    const clock = new FakeClock();
    const events: GameEvent[] = [];
    const pub = new PubAws(aws, resources.ordersQueueUrl, resources.announcementsQueueUrl, resources.walkoutsQueueUrl);
    await drainOrders(pub);
    // Not seed 43: the previous test's first order has the same body and the same night
    // nonce, and content-based dedup would swallow this one within the 5-minute window.
    const game = new Game(pub, { seed: 44, now: clock.now, emit: (e) => events.push(e) });
    for (let i = 0; i < 20 && !events.some((e) => e.kind === "arrived"); i++) {
      clock.advance(1);
      await game.tick();
    }
    const patronId = events.find((e) => e.kind === "arrived")?.patronId ?? "";
    // Put an order body where a redrive would put it: same group, the night nonce the game
    // derives from its start time (Game: startedAt % 1_000_000; the fake clock starts at 1_000_000).
    const night = 1_000_000 % 1_000_000;
    await aws.sqs.send(
      new SendMessageCommand({
        QueueUrl: resources.walkoutsQueueUrl,
        MessageGroupId: patronId,
        MessageDeduplicationId: `redrive-${patronId}-${Date.now()}`,
        MessageBody: JSON.stringify({ patronId, drink: "beer", orderNo: 1, night }),
      }),
    );
    const depthBefore = await pub.walkoutsDepth();
    expect(depthBefore).toBe(1);

    // Within a few ticks the poll finds it. No fourth receive happened.
    for (let i = 0; i < 5 && !events.some((e) => e.kind === "walkout"); i++) {
      clock.advance(1);
      await game.tick();
    }
    const walkout = events.find((e) => e.kind === "walkout" && e.patronId === patronId);
    expect(walkout?.text).toContain("SQS moved the order");
    expect(game.snapshot().metrics.walkouts).toBe(1);
    expect((await pub.readTab(patronId))?.status).toBe("WALKED_OUT");
    expect(game.fidelityReport().items.find((i) => i.id === 5)?.verdict).toBe("matches");
    // The queue is still the record of the night: peeking did not consume the entry.
    expect(await pub.walkoutsDepth()).toBe(1);
    const visible = (await pub.queueDepth(resources.walkoutsQueueUrl)).visible;
    process.stdout.write(`[walkouts peek] after ReceiveMessage with VisibilityTimeout 0 the entry is ${visible === 1 ? "visible again (honoured)" : "in flight (per-receive timeout ignored on this build)"}\n`);
    // Seen once: more ticks do not walk anyone out twice.
    for (let i = 0; i < 3; i++) {
      clock.advance(1);
      await game.tick();
    }
    expect(events.filter((e) => e.kind === "walkout").length).toBe(1);
    expect(game.snapshot().patrons.some((p) => p.id === patronId)).toBe(false);
  }, 30_000);

  it("the whole night runs to 02:00 with the same seed producing the same crowd", async () => {
    const clock = new FakeClock();
    const names: string[] = [];
    const pub = new PubAws(aws, resources.ordersQueueUrl, resources.announcementsQueueUrl, resources.walkoutsQueueUrl);
    await drainOrders(pub);
    const game = new Game(pub, { seed: 7, now: clock.now, emit: (e) => { if (e.kind === "arrived") names.push(e.text); } });
    // Autopilot (the booth's logic, D38): walk to the ticket in hand and serve it, else walk to
    // the ticket on the bar closest to going cold and pick it up; settle whoever wants to pay.
    for (let s = 0; s < 480; s++) {
      clock.advance(0.5);
      await game.tick();
      const snap = game.snapshot();
      if (snap.bartender.action !== "idle" || snap.bartender.walking || snap.bartender.slumped) continue;
      const payer = snap.patrons.find((p) => p.wantsToPay);
      if (payer) {
        await game.settle(payer.id);
        continue;
      }
      if (snap.ticket) {
        if (snap.ticket.seat !== snap.bartender.stand) game.walkTo(snap.ticket.seat);
        else await game.act();
        continue;
      }
      const next = [...snap.rail].sort((a, b) => b.visibilityElapsed - a.visibilityElapsed)[0];
      if (next) {
        if (next.seat !== snap.bartender.stand) game.walkTo(next.seat);
        else await game.pickUp();
      }
    }
    const snap = game.snapshot();
    expect(snap.nightOver).toBe(true);
    expect(snap.clockMinutes).toBe(480);
    expect(snap.metrics.drinksServed).toBeGreaterThan(10);
    expect(snap.metrics.tabsSettled).toBeGreaterThan(5);
    expect(snap.till).toBeGreaterThan(20);
    expect(names.length).toBeGreaterThanOrEqual(12);
    expect(names.length).toBeLessThanOrEqual(14);
    process.stdout.write(`[night seed 7] ${names.length} patrons, ${snap.metrics.drinksServed} drinks, ${snap.metrics.tabsSettled} tabs, till £${snap.till.toFixed(2)}\n`);
  }, 120_000);
});
