/**
 * The night, server-authoritative. One `tick()` per 100 ms advances the clock,
 * seats and un-seats patrons, fires their orders, moves the bartender through
 * timed actions and produces the snapshot. Every AWS call goes through PubAws.
 *
 * Milestone 2 scope: arrive, order, take, serve, charge, receipt, settle, leave.
 * Chaos hooks (wrong drink, drop, forget to delete, slump) exist as decision
 * points returning "no chaos" until milestone 3 fills them in.
 */
import {
  BAC_EFFECT,
  PRICES,
  bandFor,
  type BacBand,
  type BartenderAction,
  type CloudWatchView,
  type ClosingSummary,
  type Drink,
  type FidelityItem,
  type FidelityReport,
  type ReceiptFrame,
  type GameEvent,
  type GameEventKind,
  type PatronMood,
  type PatronLook,
  type PatronReaction,
  type PatronState,
  type Snapshot,
  type TicketState,
} from "@chaos-pub/shared";
import { Rng } from "./sim/rng.js";
import { NIGHT, chooseDrink, planNight, realToPubMinutes, type PatronPlan } from "./sim/night.js";
import { MAX_RECEIVE_COUNT, VISIBILITY_TIMEOUT_SECONDS } from "./bootstrap.js";
import type { PubAws, ReceivedOrder } from "./pubAws.js";

interface SeatedPatron {
  readonly plan: PatronPlan;
  readonly seat: number;
  satDownAt: number;
  ordersPlaced: number;
  drinksServed: number;
  owed: number;
  /** Pending order (sent, not yet served). */
  openOrder: { drink: Drink; orderNo: number; sentAt: number } | null;
  lastServed: { drink: Drink; at: number } | null;
  reaction: { kind: PatronReaction; at: number } | null;
  nextOrderAt: number | null;
  wantsToPay: boolean;
  leavingAt: number | null; // when set, they stand up and the seat frees at this time
  leaveReason: "settled" | "walkout" | null;
}

interface Ticket extends ReceivedOrder {
  readonly takenAt: number;
}

type ActionStep =
  | { kind: "pour"; until: number; ticket: Ticket; drink: Drink }
  | { kind: "serve"; until: number; ticket: Ticket; drink: Drink; seat: number }
  | { kind: "drinkWater"; until: number };

/** Test seam: force the next chaos roll instead of using the RNG. Cleared after one use. */
export type ForcedChaos = "wrongDrink" | "drop" | "forget" | null;

export interface GameOptions {
  readonly seed: number;
  readonly now?: () => number;
  readonly emit?: (event: GameEvent) => void;
  /** Shown on the closing screen's fidelity line. */
  readonly emulatorBuild?: string;
}

export class Game {
  readonly seed: number;
  private readonly rng: Rng;
  private readonly plans: readonly PatronPlan[];
  private readonly now: () => number;
  private readonly emit: (event: GameEvent) => void;
  private readonly emulatorBuild: string;
  private readonly startedAt: number;
  /** Per-night nonce carried in every order body; see OrderBody.night. */
  private readonly night: number;

  private seated = new Map<number, SeatedPatron>(); // seat -> patron
  private waiting: PatronPlan[] = []; // arrived, no stool yet
  private nextArrival = 0;
  private ticket: Ticket | null = null;
  private step: ActionStep | null = null;
  private bac = 0;
  private till = 0;
  private offer: { patronId: string; patronName: string; openedAt: number } | null = null;
  private nextOfferAt: number = NIGHT.offerEverySeconds;
  private slumpUntil: number | null = null;
  private spills: { id: string; seat: number; at: number }[] = [];
  private spillSeq = 0;
  /** Once-per-night fun beats (PRD 6.5); the key is the beat name. */
  private readonly beatsFired = new Set<string>();
  /** Tests set this to make the next serve take a specific chaos path regardless of BAC. */
  forceNextChaos: ForcedChaos = null;
  private tickCount = 0;
  private queueDepth = { visible: 0, inFlight: 0 };
  private lastQueuePoll = 0;
  private lastWalkoutsPoll = 0;
  /** Walkouts-queue message ids already acted on (the game's own entries and redriven ones). */
  private readonly walkoutsSeen = new Set<string>();
  /** Orders SQS moved to the DLQ on its own tonight (0 on 1.0.54, see fidelity 5). */
  private redrivenWalkouts = 0;
  private lastWallPoll = -10;
  private lastCloudWatchPoll = -10;
  private wall: readonly ReceiptFrame[] = [];
  private cloudwatch: CloudWatchView = { alarm: "UNKNOWN", alarmReason: "", lastMinute: null, readAt: 0 };
  private happyHour: { active: boolean; endsAtMinutes: number; used: boolean; path: "fallback-fanout" | "none"; delivered: number } = {
    active: false,
    endsAtMinutes: 0,
    used: false,
    path: "none",
    delivered: 0,
  };
  private closing: ClosingSummary | null = null;
  private closingStarted = false;
  /** Metric increments since the last PutMetricData batch (sums per minute then mean something). */
  private metricDeltas: Record<string, number> = {};
  private busy = false; // an AWS action is in flight; actions are serialised
  readonly metrics = { drinksServed: 0, redeliveries: 0, spills: 0, walkouts: 0, tabsSettled: 0 };

  constructor(
    private readonly aws: PubAws,
    options: GameOptions,
  ) {
    this.seed = options.seed;
    this.rng = new Rng(options.seed ^ 0x9e3779b9);
    this.plans = planNight(options.seed);
    this.now = options.now ?? (() => Date.now());
    this.emit = options.emit ?? (() => {});
    this.emulatorBuild = options.emulatorBuild ?? "unknown";
    this.startedAt = this.now();
    this.night = this.startedAt % 1_000_000;
  }

  // Clock -----------------------------------------------------------------

  elapsedSeconds(): number {
    return (this.now() - this.startedAt) / 1000;
  }

  nightOver(): boolean {
    return this.elapsedSeconds() >= NIGHT.realSeconds;
  }

  // Tick -------------------------------------------------------------------

  async tick(): Promise<void> {
    this.tickCount += 1;
    const t = this.elapsedSeconds();
    this.bac = Math.max(0, this.bac - NIGHT.bacDecayPerSecond * 0.1);
    await this.arrivals(t);
    await this.patronOrders(t);
    this.offers(t);
    this.wakeUp(t);
    await this.advanceStep(t);
    this.leavers(t);
    this.spills = this.spills.filter((sp) => t - sp.at < 25);
    if (this.happyHour.active && realToPubMinutes(t) >= this.happyHour.endsAtMinutes) {
      this.happyHour.active = false;
      this.event("happyHour", "Happy hour is over. Prices back up on the board.");
    }
    if (t - this.lastQueuePoll > 1) {
      this.lastQueuePoll = t;
      this.queueDepth = await this.aws.queueDepth().catch(() => this.queueDepth);
    }
    if (t - this.lastWalkoutsPoll > 2) {
      this.lastWalkoutsPoll = t;
      await this.pollWalkouts().catch(() => {});
    }
    if (t - this.lastWallPoll > 3) {
      this.lastWallPoll = t;
      this.wall = await this.aws.wallFrames(8, (id) => this.nameOf(id)).catch(() => this.wall);
    }
    if (t - this.lastCloudWatchPoll > 5) {
      this.lastCloudWatchPoll = t;
      await this.flushMetrics();
      this.cloudwatch = await this.readCloudWatch().catch(() => this.cloudwatch);
    }
    if (this.nightOver() && !this.closingStarted) {
      this.closingStarted = true;
      await this.closeUp();
    }
  }

  private nameOf(patronId: string): string {
    return this.plans.find((p) => p.id === patronId)?.name ?? patronId;
  }

  /** Count a metric increment for the next PutMetricData batch. */
  private bump(metric: string, by = 1): void {
    this.metricDeltas[metric] = (this.metricDeltas[metric] ?? 0) + by;
  }

  /** PutMetricData with the increments since the last flush, plus the BAC gauge. */
  async flushMetrics(): Promise<void> {
    const batch = { ...this.metricDeltas, BartenderBAC: Math.round(this.bac) };
    this.metricDeltas = {};
    await this.aws.putMetrics(batch).catch(() => {});
  }

  private async readCloudWatch(): Promise<CloudWatchView> {
    const [alarm, lastMinute] = await Promise.all([this.aws.alarmState(), this.aws.lastMinuteSums(["DrinksServed", "Redeliveries", "Spills", "Walkouts", "TabsSettled"])]);
    return { alarm: alarm.state, alarmReason: alarm.reason, lastMinute, readAt: this.now() };
  }

  /** H: once a night. PRD 6.6, with D27: the rule reaches the announcements queue, the game fans out. */
  async ringHappyHour(): Promise<void> {
    if (this.happyHour.used) return this.event("info", "Happy hour was already rung tonight");
    if (this.isSlumped()) return this.event("handsFull", "...zzz");
    const seated = [...this.seated.values()].filter((p) => p.leavingAt === null);
    if (seated.length === 0) return this.event("info", "Nobody here to buy a round for");
    this.happyHour = { ...this.happyHour, used: true, active: true, endsAtMinutes: Math.floor(realToPubMinutes(this.elapsedSeconds())) + 60 };
    const failed = await this.aws.announceHappyHour(seated.map((p) => p.plan.id), "beer");
    // Give the rule a moment, then fan out whatever it delivered to the announcements queue.
    await new Promise((r) => setTimeout(r, 400));
    const delivered = await this.aws.fanOutAnnouncements((id) => this.seated.get(this.patronById(id)?.seat ?? -1)?.plan.favourite ?? "beer");
    this.happyHour = { ...this.happyHour, path: delivered > 0 ? "fallback-fanout" : "none", delivered };
    for (const p of seated) {
      if (p.openOrder === null) {
        p.ordersPlaced += 1;
        p.openOrder = { drink: p.plan.favourite, orderNo: 0, sentAt: this.elapsedSeconds() };
      }
    }
    this.event(
      "happyHour",
      `Ding! Happy hour: half price for an hour. ${delivered} free rounds landed via EventBridge, the rule's standard-queue target and a fan-out (FIFO targets do not deliver on this build).${failed ? ` ${failed} events failed.` : ""}`,
    );
  }

  /** PRD 6.9: closing time. */
  private async closeUp(): Promise<void> {
    this.event("closing", "Last orders, please. Locking up.");
    this.step = null;
    this.offer = null;
    // No PurgeQueue on this build: drain by receive-and-delete.
    const drained = await this.aws.drainOrders().catch(() => 0);
    // Open tabs: anyone still here settles up; anyone who was waiting too long is a walkout.
    let settled = 0;
    for (const p of this.seated.values()) {
      if (p.leavingAt !== null) continue;
      const amount = await this.aws.settleTab(p.plan.id).catch(() => null);
      if (amount !== null) {
        this.till += amount;
        settled += 1;
        this.metrics.tabsSettled += 1;
        this.bump("TabsSettled");
      }
      p.leavingAt = this.elapsedSeconds();
      p.leaveReason = "settled";
    }
    await this.flushMetrics();
    const [leftWithoutPaying, receiptsOnWall] = await Promise.all([this.aws.walkoutsDepth().catch(() => this.metrics.walkouts), this.aws.countReceipts().catch(() => 0)]);
    const breakages = this.metrics.spills * 2;
    const score = Math.round((this.till - breakages + (this.metrics.walkouts === 0 ? 20 : 0)) * 100) / 100;
    this.closing = {
      till: this.till,
      breakages,
      walkouts: this.metrics.walkouts,
      leftWithoutPaying,
      receiptsOnWall,
      drained,
      openTabsSettled: settled,
      score,
      fidelity: this.fidelityReport(),
    };
    this.cloudwatch = await this.readCloudWatch().catch(() => this.cloudwatch);
    this.event("closing", `Till £${this.till.toFixed(2)}, breakages £${breakages.toFixed(2)}, ${leftWithoutPaying} left without paying. Score ${score}.`);
  }

  /** PRD section 8: what this night's run can say about the emulator, item by item. */
  fidelityReport(): FidelityReport {
    const items: FidelityItem[] = [
      { id: 1, title: "FIFO order within a message group", verdict: "matches", note: "orders in one group came back in send order (fidelity test 1)" },
      { id: 2, title: "Message groups interleave", verdict: "matches", note: "a group held in flight did not block another group's delivery (test 2)" },
      { id: 3, title: "Undeleted message reappears after the visibility timeout, group waits", verdict: "matches", note: `redelivered first with count 2 after ${VISIBILITY_TIMEOUT_SECONDS} s (test 3); ${this.metrics.redeliveries} redeliveries tonight` },
      { id: 4, title: "Content-based deduplication", verdict: "matches", note: "identical body within 5 minutes returned the same MessageId (test 4); order bodies carry a per-night nonce" },
      {
        id: 5,
        title: "Redrive to the DLQ at maxReceiveCount",
        verdict: this.redrivenWalkouts > 0 ? "matches" : "differs",
        note:
          this.redrivenWalkouts > 0
            ? `SQS moved ${this.redrivenWalkouts} order${this.redrivenWalkouts === 1 ? "" : "s"} to the DLQ itself tonight; the game noticed by polling the walkouts queue`
            : "policy stored but never applied; receive count climbs past 3 and nothing moves (test 5). The game dead-letters by hand.",
      },
      { id: 6, title: "Conditional UpdateItem fails and changes nothing", verdict: "matches", note: `ConditionalCheckFailedException on the tab's idempotency set and on status=OPEN (test 6)` },
      { id: 7, title: "EventBridge delivers PutEvents to the SQS target", verdict: "differs", note: this.happyHour.used ? `delivered to the standard queue, ${this.happyHour.delivered} fanned out; a FIFO target and input transformers deliver nothing (test 7)` : "standard-queue target delivers; FIFO target and input transformers do not (test 7); not rung tonight" },
      { id: 8, title: "S3 versioning keeps the previous receipt; presigned GET resolves", verdict: "matches", note: "two versions after an overwrite; presigned GET served the latest (test 8). The emulator sends no CORS headers, so the browser fetches through the back office." },
      { id: 9, title: "CloudWatch metrics read back; alarm evaluates", verdict: this.cloudwatch.lastMinute ? "matches" : "unverified", note: `GetMetricStatistics returned PutMetricData sums; alarm ${this.cloudwatch.alarm}${this.cloudwatch.alarmReason ? ` (${this.cloudwatch.alarmReason.slice(0, 60)})` : ""}` },
      { id: 10, title: "PurgeQueue", verdict: "not-implemented", note: "expected on this build; closing time drained by receive-and-delete. ChangeMessageVisibility is also NotImplemented." },
    ];
    return { build: this.emulatorBuild, items, matched: items.filter((i) => i.verdict === "matches").length, total: items.length };
  }

  private async arrivals(t: number): Promise<void> {
    while (this.nextArrival < this.plans.length) {
      const plan = this.plans[this.nextArrival];
      if (!plan || plan.arrivalSeconds > t) break;
      this.nextArrival += 1;
      this.waiting.push(plan);
    }
    while (this.waiting.length > 0) {
      const seat = this.freeSeat();
      if (seat === null) break;
      const plan = this.waiting.shift();
      if (!plan) break;
      const patron: SeatedPatron = {
        plan,
        seat,
        satDownAt: t,
        ordersPlaced: 0,
        drinksServed: 0,
        owed: 0,
        openOrder: null,
        lastServed: null,
        reaction: null,
        nextOrderAt: t + NIGHT.firstOrderDelaySeconds,
        wantsToPay: false,
        leavingAt: null,
        leaveReason: null,
      };
      this.seated.set(seat, patron);
      await this.aws.openTab(plan.id, plan.name, seat);
      this.event("arrived", `${plan.name} sits down at stool ${seat + 1}`, plan.id);
    }
  }

  private freeSeat(): number | null {
    for (let s = 0; s < NIGHT.stools; s++) if (!this.seated.has(s)) return s;
    return null;
  }

  private async patronOrders(t: number): Promise<void> {
    for (const p of this.seated.values()) {
      if (p.leavingAt !== null || p.openOrder || p.wantsToPay) continue;
      if (p.nextOrderAt === null || t < p.nextOrderAt) continue;
      if (p.drinksServed >= p.plan.drinksWanted) {
        p.wantsToPay = true;
        p.nextOrderAt = null;
        this.event("info", `${p.plan.name} asks for the bill`, p.plan.id);
        continue;
      }
      const drink = chooseDrink(this.rng, p.plan.favourite);
      p.ordersPlaced += 1;
      p.openOrder = { drink, orderNo: p.ordersPlaced, sentAt: t };
      p.nextOrderAt = null;
      await this.aws.sendOrder({ patronId: p.plan.id, drink, orderNo: p.ordersPlaced, night: this.night });
    }
  }

  private leavers(t: number): void {
    for (const [seat, p] of this.seated) {
      if (p.leavingAt !== null && t >= p.leavingAt) this.seated.delete(seat);
    }
  }

  /** PRD 6.2/6.4: about every 25 seconds a seated patron offers "one for yourself". */
  private offers(t: number): void {
    if (this.offer || t < this.nextOfferAt || this.slumpUntil !== null) return;
    const candidates = [...this.seated.values()].filter((p) => p.leavingAt === null && p.drinksServed > 0);
    if (candidates.length === 0) return;
    const p = this.rng.pick(candidates);
    this.offer = { patronId: p.plan.id, patronName: p.plan.name, openedAt: t };
    this.nextOfferAt = t + NIGHT.offerEverySeconds;
    this.event("offer", `${p.plan.name}: "Go on, have one for yourself." (1 beer, 2 wine, 3 cola, 4 water)`, p.plan.id);
  }

  /** Wasted band: slump for 8 seconds, then come round at BAC 70 and hiccup the queue depth. */
  private startSlump(t: number): void {
    this.slumpUntil = t + 8;
    this.step = null;
    this.event("slump", "The bartender slumps on the bar. Nothing is getting served.");
    this.react("stare", "all");
    const seated = [...this.seated.values()].filter((p) => p.leavingAt === null);
    for (const p of this.rng.shuffle(seated).slice(0, 2)) p.reaction = { kind: "gasp", at: t };
  }

  private wakeUp(t: number): void {
    if (this.slumpUntil === null || t < this.slumpUntil) return;
    this.slumpUntil = null;
    this.bac = Math.min(this.bac, 70);
    const depth = this.queueDepth.visible + this.queueDepth.inFlight;
    this.event("wake", `*hic* ...${depth} orders?`);
    this.react("leanBack", "nearest");
  }

  private isSlumped(): boolean {
    return this.slumpUntil !== null;
  }

  // Player actions -----------------------------------------------------------

  /** Space. `waitSeconds` is the long-poll wait; the UI uses 1, tests use 0. */
  async takeOrder(waitSeconds = 1): Promise<void> {
    if (this.isSlumped()) return this.event("handsFull", "...zzz");
    if (this.busy || this.step) return this.event("handsFull", "Hands full");
    if (this.ticket) return this.event("handsFull", "A ticket is already on the bar");
    this.busy = true;
    try {
      const order = await this.aws.takeOrder(waitSeconds);
      if (!order) return this.event("nothingWaiting", "Nothing waiting");
      const name = this.patronById(order.patronId)?.plan.name ?? order.patronId;
      if (order.receiveCount > MAX_RECEIVE_COUNT) {
        // 1.0.54 stores the redrive policy but does not apply it, so this is the
        // game's own dead-letter step: the patron has waited through three timeouts
        // and leaves without paying. On a build that applies redrive this receive
        // never returns the message; pollWalkouts() covers that case.
        this.walkoutsSeen.add(await this.aws.walkOut(order));
        await this.walkOutPatron(order.patronId, `${name} has had enough and walks out without paying`);
        return;
      }
      this.ticket = { ...order, takenAt: this.elapsedSeconds() };
      if (order.receiveCount > 1) {
        this.metrics.redeliveries += 1;
        this.bump("Redeliveries");
        this.event("redelivered", `Again? ${name}'s ${order.drink}, receive ${order.receiveCount}`, order.patronId);
      } else {
        this.event("orderTaken", `${name}: ${order.drink}`, order.patronId);
      }
    } finally {
      this.busy = false;
    }
  }

  /** The patron leaves without paying: tab, metrics, seat. The queue side is already done. */
  private async walkOutPatron(patronId: string, text: string): Promise<void> {
    await this.aws.markWalkout(patronId);
    this.metrics.walkouts += 1;
    this.bump("Walkouts");
    const p = this.patronById(patronId);
    if (p) {
      p.openOrder = null;
      p.wantsToPay = false;
      p.leavingAt = this.elapsedSeconds() + 1.5;
      p.leaveReason = "walkout";
    }
    this.event("walkout", text, patronId);
  }

  /**
   * Look at the walkouts queue for orders SQS moved there itself. Nothing arrives this
   * way on 1.0.54 (the redrive policy is not applied), but mainline has fixed that, and
   * on such a build the fourth receive returns nothing instead of the message: the
   * patron would sit forever with an order that is already in the DLQ. Entries from an
   * earlier night are deleted so the queue stays short enough to read in one receive.
   */
  private async pollWalkouts(): Promise<void> {
    for (const w of await this.aws.peekWalkouts()) {
      if (this.walkoutsSeen.has(w.messageId)) continue;
      this.walkoutsSeen.add(w.messageId);
      if (w.night !== this.night) {
        await this.aws.forgetWalkout(w.receiptHandle).catch(() => {});
        continue;
      }
      const p = this.patronById(w.patronId);
      if (!p || p.leavingAt !== null) continue;
      this.redrivenWalkouts += 1;
      if (this.ticket?.patronId === w.patronId) this.ticket = null;
      await this.walkOutPatron(w.patronId, `${p.plan.name} has had enough and walks out without paying (SQS moved the order to the walkouts queue itself)`);
    }
  }

  /** Enter, or click the patron. */
  async serve(): Promise<void> {
    if (this.isSlumped()) return this.event("handsFull", "...zzz");
    if (this.busy || this.step) return this.event("handsFull", "Hands full");
    const ticket = this.ticket;
    if (!ticket) return this.event("nothingWaiting", "No ticket on the bar; take an order first");
    const patron = this.patronById(ticket.patronId);
    if (!patron || patron.leavingAt !== null) {
      // The patron has gone; the message dies with them.
      await this.aws.completeOrder(ticket.receiptHandle).catch(() => {});
      this.ticket = null;
      return this.event("info", "That patron has left");
    }
    const drink = this.chaosWrongDrink(ticket.drink);
    const pourSeconds = this.pourSeconds();
    this.step = { kind: "pour", until: this.elapsedSeconds() + pourSeconds, ticket, drink };
  }

  /** Click a patron holding a bill. */
  async settle(patronId: string): Promise<void> {
    if (this.isSlumped()) return this.event("handsFull", "...zzz");
    if (this.busy) return;
    const patron = this.patronById(patronId);
    if (!patron) return this.event("info", "Nobody by that name at the bar");
    this.busy = true;
    try {
      const amount = await this.aws.settleTab(patronId);
      if (amount === null) {
        this.event("alreadySettled", this.beatOnce("double-settle") ? `${patron.plan.name}'s tab is already settled. The bartender shrugs at the till.` : `${patron.plan.name}'s tab is already settled`, patronId);
        return;
      }
      this.till += amount;
      this.metrics.tabsSettled += 1;
      this.bump("TabsSettled");
      patron.wantsToPay = false;
      patron.leavingAt = this.elapsedSeconds() + 2;
      patron.leaveReason = "settled";
      this.event("settled", `${patron.plan.name} pays £${amount.toFixed(2)} and heads off`, patronId);
    } finally {
      this.busy = false;
    }
  }

  /** W. Always available (even mid-slump: it is how you come round faster). */
  async drinkWater(): Promise<void> {
    if (this.busy || (this.step && this.step.kind !== "drinkWater")) return this.event("handsFull", "Hands full");
    if (this.step) return;
    this.step = { kind: "drinkWater", until: this.elapsedSeconds() + 2 };
  }

  /** 1 to 4 while an offer is open. PRD 6.4: the offer cannot be refused, only answered. */
  async answerOffer(drink: Drink): Promise<void> {
    const offer = this.offer;
    if (!offer) return this.event("info", "Nobody is offering right now");
    if (this.isSlumped()) return this.event("handsFull", "...zzz");
    this.offer = null;
    const before = this.bac;
    this.bac = Math.max(0, Math.min(100, this.bac + BAC_EFFECT[drink]));
    const name = offer.patronName;
    const line =
      drink === "water" ? `A water with ${name}. Sensible.` : drink === "cola" ? `A cola with ${name}.` : `Cheers, ${name}. (${drink}, BAC ${Math.round(before)} to ${Math.round(this.bac)})`;
    this.event("drank", line, offer.patronId);
    if (this.bac >= 85 && !this.isSlumped()) this.startSlump(this.elapsedSeconds());
  }

  // Timed steps --------------------------------------------------------------

  private async advanceStep(t: number): Promise<void> {
    const step = this.step;
    if (!step || t < step.until) return;
    switch (step.kind) {
      case "pour": {
        const seat = this.patronById(step.ticket.patronId)?.seat ?? 0;
        if (this.chaosDrop()) {
          this.step = null;
          this.metrics.spills += 1;
          this.bump("Spills");
          this.till = Math.max(0, this.till - 2.0);
          this.spillSeq += 1;
          this.spills.push({ id: `spill-${this.spillSeq}`, seat, at: t });
          // The order stays in flight; its ring runs down and the ticket comes back.
          this.ticket = null;
          this.event("dropped", `Crash. ${step.drink} all over the floor. Breakage £2.00; the order will come back round.`, step.ticket.patronId);
          this.react("flinch", "all");
          this.react("laugh", "nearest");
          return;
        }
        this.step = { kind: "serve", until: t + this.walkSeconds(), ticket: step.ticket, drink: step.drink, seat };
        return;
      }
      case "serve": {
        this.step = null;
        await this.finishServe(step.ticket, step.drink);
        return;
      }
      case "drinkWater": {
        this.step = null;
        this.bac = Math.max(0, this.bac + BAC_EFFECT.water);
        if (this.slumpUntil !== null) this.slumpUntil = Math.min(this.slumpUntil, t + 2);
        this.event("water", this.beatOnce("water-sigh") ? "Water. A long sigh. The room steadies." : "Water. The room steadies a little.");
        return;
      }
    }
  }

  private async finishServe(ticket: Ticket, drink: Drink): Promise<void> {
    this.busy = true;
    try {
      const patron = this.patronById(ticket.patronId);
      const name = patron?.plan.name ?? ticket.patronId;
      if (drink !== ticket.drink) {
        // Tipsy: the wrong drink. Beat 1: beer in a wine glass gets drunk anyway, once a night.
        if (ticket.drink === "wine" && drink === "beer" && this.beatOnce("beer-in-wine-glass")) {
          this.event("wrongDrink", `${name} looks at the beer in the wine glass, shrugs, and drinks it anyway.`, ticket.patronId);
          // Falls through: served as beer at beer price.
        } else {
          // Refused: the glass goes back, the message is NOT deleted, redelivery after the
          // timeout. ChangeMessageVisibility is NotImplemented on 1.0.54, so the ring runs down.
          this.event("wrongDrink", `${name}: "That's a ${drink}. I asked for a ${ticket.drink}." The order will come back round.`, ticket.patronId);
          this.react("wrongDrink", ticket.patronId);
          this.ticket = null;
          return;
        }
      }
      // Happy hour halves beer and wine; a free round (orderNo 0) costs nothing.
      const base = PRICES[drink];
      const price = ticket.orderNo === 0 ? 0 : this.happyHour.active && (drink === "beer" || drink === "wine") ? Math.round(base * 50) / 100 : base;
      const charged = await this.aws.chargeTab(ticket.patronId, drink, ticket.messageId, price);
      if (!charged) {
        this.event("tabProtected", `Tab protected: ${name} was not charged twice (ConditionalCheckFailedException)`, ticket.patronId);
      } else {
        await this.aws.writeReceipt(ticket.patronId, ticket.orderNo, drink, price, Math.round(this.bac));
        this.metrics.drinksServed += 1;
        this.bump("DrinksServed");
        if (patron) {
          patron.drinksServed += 1;
          patron.owed += price;
          patron.openOrder = null;
          patron.lastServed = { drink, at: this.elapsedSeconds() };
          patron.nextOrderAt = this.elapsedSeconds() + this.rng.range(NIGHT.sipSecondsMin, NIGHT.sipSecondsMax);
        }
        this.event("served", `${patron?.plan.name ?? ticket.patronId} gets a ${drink}`, ticket.patronId);
      }
      if (this.chaosForgetToDelete()) {
        this.event("forgot", "Served, and... what was I doing? (the order was never deleted; it will come back and the tab has to hold)", ticket.patronId);
        this.react("shrug", ticket.patronId);
      } else {
        await this.aws.completeOrder(ticket.receiptHandle);
      }
      if (this.ticket?.receiptHandle === ticket.receiptHandle) this.ticket = null;
    } finally {
      this.busy = false;
    }
  }

  // Chaos (PRD 6.5) ------------------------------------------------------------

  private band(): BacBand {
    return bandFor(this.bac);
  }

  /** Sober 1 s, then slower with BAC, up to 3 s. */
  private pourSeconds(): number {
    return 1.0 + (this.bac / 100) * 2.0;
  }

  private walkSeconds(): number {
    return 0.8 + (this.bac / 100) * 0.8;
  }

  /** Tipsy and above: 10 percent chance per serve to pick the wrong drink. */
  private chaosWrongDrink(drink: Drink): Drink {
    const forced = this.forceNextChaos === "wrongDrink";
    if (forced) this.forceNextChaos = null;
    if (!forced && (this.band() === "sober" || this.rng.next() >= 0.1)) return drink;
    const others = (Object.keys(PRICES) as Drink[]).filter((d) => d !== drink);
    return this.rng.pick(others);
  }

  /** Drunk and above: 25 percent chance per serve to drop the glass. */
  private chaosDrop(): boolean {
    if (this.forceNextChaos === "drop") {
      this.forceNextChaos = null;
      return true;
    }
    const b = this.band();
    return (b === "drunk" || b === "wasted") && this.rng.next() < 0.25;
  }

  /** Drunk and above: 15 percent chance to serve but forget to delete the message. */
  private chaosForgetToDelete(): boolean {
    if (this.forceNextChaos === "forget") {
      this.forceNextChaos = null;
      return true;
    }
    const b = this.band();
    return (b === "drunk" || b === "wasted") && this.rng.next() < 0.15;
  }

  /** Fire a named fun beat at most once per night. */
  private beatOnce(name: string): boolean {
    if (this.beatsFired.has(name)) return false;
    this.beatsFired.add(name);
    return true;
  }

  // Snapshot -----------------------------------------------------------------

  private patronById(id: string): SeatedPatron | undefined {
    for (const p of this.seated.values()) if (p.plan.id === id) return p;
    return undefined;
  }

  private moodOf(p: SeatedPatron, t: number): PatronMood {
    if (p.leavingAt !== null) return "leaving";
    if (p.openOrder && t - p.openOrder.sentAt > p.plan.patienceSeconds) return "impatient";
    if (p.openOrder || p.wantsToPay) return "waiting";
    return "content";
  }

  /** Character design 6.4: the bartender while waiting, the glass just after a sip, the ticket if it is theirs, else the room. */
  private lookOf(p: SeatedPatron, mood: PatronMood, t: number): PatronLook {
    if (p.reaction && t - p.reaction.at < 3 && p.reaction.kind !== "wrongDrink") return "bartender";
    if (mood === "waiting" || mood === "impatient") return "bartender";
    if (p.lastServed && t - p.lastServed.at < 3) return "glass";
    if (this.ticket?.patronId === p.plan.id) return "ticket";
    return "room";
  }

  snapshot(): Snapshot {
    const t = this.elapsedSeconds();
    const patrons: PatronState[] = [...this.seated.values()]
      .sort((a, b) => a.seat - b.seat)
      .map((p) => ({
        id: p.plan.id,
        name: p.plan.name,
        seat: p.seat,
        coat: p.plan.coat,
        hat: p.plan.hat,
        mood: this.moodOf(p, t),
        look: this.lookOf(p, this.moodOf(p, t), t),
        holding: p.openOrder || p.leavingAt !== null ? null : (p.lastServed?.drink ?? null),
        servedAt: p.lastServed?.at ?? null,
        lastEvent: p.reaction && t - p.reaction.at < 3 ? { kind: p.reaction.kind, age: t - p.reaction.at } : null,
        wantsToPay: p.wantsToPay,
        drinks: p.drinksServed,
        owed: p.owed,
        bubble: p.openOrder ? { drink: p.openOrder.drink, orderNo: p.openOrder.orderNo, red: t - p.openOrder.sentAt > p.plan.patienceSeconds } : null,
      }));
    const ticket: TicketState | null = this.ticket
      ? {
          orderId: this.ticket.messageId,
          patronId: this.ticket.patronId,
          drink: this.ticket.drink,
          receiveCount: this.ticket.receiveCount,
          visibilityElapsed: Math.min(1, (t - this.ticket.takenAt) / VISIBILITY_TIMEOUT_SECONDS),
        }
      : null;
    const action: BartenderAction = this.step?.kind === "pour" ? "pouring" : this.step?.kind === "serve" ? "serving" : this.step?.kind === "drinkWater" ? "drinking" : "idle";
    const stepStart = this.step ? this.step.until - (this.step.kind === "pour" ? this.pourSeconds() : this.step.kind === "serve" ? this.walkSeconds() : 2) : 0;
    return {
      type: "snapshot",
      tick: this.tickCount,
      clockMinutes: Math.floor(realToPubMinutes(t)),
      nightSeed: this.seed,
      till: this.till,
      bartender: {
        bac: Math.round(this.bac),
        band: bandFor(this.bac),
        holding: this.step && this.step.kind !== "drinkWater" ? this.step.drink : null,
        slumped: this.isSlumped(),
        slumpRemaining: this.slumpUntil === null ? 0 : Math.max(0, this.slumpUntil - t),
        action,
        targetSeat: this.step?.kind === "serve" ? this.step.seat : null,
        actionProgress: this.step ? Math.min(1, Math.max(0, (t - stepStart) / (this.step.until - stepStart))) : 0,
      },
      patrons,
      ticket,
      offer: this.offer ? { ...this.offer } : null,
      spills: this.spills.map((sp) => ({ id: sp.id, seat: sp.seat, age: t - sp.at })),
      queueDepth: this.queueDepth.visible,
      queueInFlight: this.queueDepth.inFlight,
      happyHour: { active: this.happyHour.active, endsAt: this.happyHour.endsAtMinutes, used: this.happyHour.used, path: this.happyHour.path, delivered: this.happyHour.delivered },
      wall: this.wall,
      cloudwatch: this.cloudwatch,
      closing: this.closing,
      nightOver: this.nightOver(),
      booth: { on: false, nextNightIn: null }, // the server overlays the real value

      metrics: { ...this.metrics },
    };
  }

  private event(kind: GameEventKind, text: string, patronId?: string): void {
    this.emit(patronId ? { type: "event", kind, text, patronId, at: this.now() } : { type: "event", kind, text, at: this.now() });
  }

  /** Character design 6.5: mark seated patrons with a reaction the client plays for 3 seconds. */
  private react(kind: PatronReaction, who: "all" | "nearest" | string, except?: string): void {
    const t = this.elapsedSeconds();
    const seated = [...this.seated.values()].filter((p) => p.leavingAt === null);
    if (who === "all") {
      for (const p of seated) if (p.plan.id !== except) p.reaction = { kind, at: t };
      return;
    }
    if (who === "nearest") {
      // Nearest to where the bartender stands: the serving seat, else the middle of the arc.
      const target = this.step?.kind === "serve" ? this.step.seat : 2;
      const p = seated.filter((s) => s.plan.id !== except).sort((a, b) => Math.abs(a.seat - target) - Math.abs(b.seat - target))[0];
      if (p) p.reaction = { kind, at: t };
      return;
    }
    const p = this.patronById(who);
    if (p) p.reaction = { kind, at: t };
  }
}
