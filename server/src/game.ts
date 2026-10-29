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
  type Drink,
  type GameEvent,
  type GameEventKind,
  type PatronMood,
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
}

export class Game {
  readonly seed: number;
  private readonly rng: Rng;
  private readonly plans: readonly PatronPlan[];
  private readonly now: () => number;
  private readonly emit: (event: GameEvent) => void;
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
    if (t - this.lastQueuePoll > 1) {
      this.lastQueuePoll = t;
      this.queueDepth = await this.aws.queueDepth().catch(() => this.queueDepth);
    }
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
  }

  private wakeUp(t: number): void {
    if (this.slumpUntil === null || t < this.slumpUntil) return;
    this.slumpUntil = null;
    this.bac = Math.min(this.bac, 70);
    const depth = this.queueDepth.visible + this.queueDepth.inFlight;
    this.event("wake", `*hic* ...${depth} orders?`);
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
        // The emulator stores the redrive policy but does not apply it, so this is
        // the game's own dead-letter step: the patron has waited through three
        // timeouts and leaves without paying.
        await this.aws.walkOut(order);
        await this.aws.markWalkout(order.patronId);
        this.metrics.walkouts += 1;
        const p = this.patronById(order.patronId);
        if (p) {
          p.openOrder = null;
          p.wantsToPay = false;
          p.leavingAt = this.elapsedSeconds() + 1.5;
          p.leaveReason = "walkout";
        }
        this.event("walkout", `${name} has had enough and walks out without paying`, order.patronId);
        return;
      }
      this.ticket = { ...order, takenAt: this.elapsedSeconds() };
      if (order.receiveCount > 1) {
        this.metrics.redeliveries += 1;
        this.event("redelivered", `Again? ${name}'s ${order.drink}, receive ${order.receiveCount}`, order.patronId);
      } else {
        this.event("orderTaken", `${name}: ${order.drink}`, order.patronId);
      }
    } finally {
      this.busy = false;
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
          this.till = Math.max(0, this.till - 2.0);
          this.spillSeq += 1;
          this.spills.push({ id: `spill-${this.spillSeq}`, seat, at: t });
          // The order stays in flight; its ring runs down and the ticket comes back.
          this.ticket = null;
          this.event("dropped", `Crash. ${step.drink} all over the floor. Breakage £2.00; the order will come back round.`, step.ticket.patronId);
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
          this.ticket = null;
          return;
        }
      }
      const price = PRICES[drink];
      const charged = await this.aws.chargeTab(ticket.patronId, drink, ticket.messageId, price);
      if (!charged) {
        this.event("tabProtected", `Tab protected: ${name} was not charged twice (ConditionalCheckFailedException)`, ticket.patronId);
      } else {
        await this.aws.writeReceipt(ticket.patronId, ticket.orderNo, drink, price, Math.round(this.bac));
        this.metrics.drinksServed += 1;
        if (patron) {
          patron.drinksServed += 1;
          patron.owed += price;
          patron.openOrder = null;
          patron.nextOrderAt = this.elapsedSeconds() + this.rng.range(NIGHT.sipSecondsMin, NIGHT.sipSecondsMax);
        }
        this.event("served", `${patron?.plan.name ?? ticket.patronId} gets a ${drink}`, ticket.patronId);
      }
      if (this.chaosForgetToDelete()) {
        this.event("forgot", "Served, and... what was I doing? (the order was never deleted; it will come back and the tab has to hold)", ticket.patronId);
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
      happyHour: false,
      nightOver: this.nightOver(),
      metrics: { ...this.metrics },
    };
  }

  private event(kind: GameEventKind, text: string, patronId?: string): void {
    this.emit(patronId ? { type: "event", kind, text, patronId, at: this.now() } : { type: "event", kind, text, at: this.now() });
  }
}
