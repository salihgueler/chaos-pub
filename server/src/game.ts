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
    await this.advanceStep(t);
    this.leavers(t);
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

  // Player actions -----------------------------------------------------------

  /** Space. `waitSeconds` is the long-poll wait; the UI uses 1, tests use 0. */
  async takeOrder(waitSeconds = 1): Promise<void> {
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
    if (this.busy) return;
    const patron = this.patronById(patronId);
    if (!patron) return this.event("info", "Nobody by that name at the bar");
    this.busy = true;
    try {
      const amount = await this.aws.settleTab(patronId);
      if (amount === null) {
        this.event("alreadySettled", `${patron.plan.name}'s tab is already settled`, patronId);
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

  /** W. */
  async drinkWater(): Promise<void> {
    if (this.busy || this.step) return this.event("handsFull", "Hands full");
    this.step = { kind: "drinkWater", until: this.elapsedSeconds() + 2 };
  }

  // Timed steps --------------------------------------------------------------

  private async advanceStep(t: number): Promise<void> {
    const step = this.step;
    if (!step || t < step.until) return;
    switch (step.kind) {
      case "pour": {
        if (this.chaosDrop()) {
          this.step = null;
          return;
        }
        this.step = { kind: "serve", until: t + this.walkSeconds(), ticket: step.ticket, drink: step.drink, seat: this.patronById(step.ticket.patronId)?.seat ?? 0 };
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
        this.event("info", "Water. The room steadies a little.");
        return;
      }
    }
  }

  private async finishServe(ticket: Ticket, drink: Drink): Promise<void> {
    this.busy = true;
    try {
      const patron = this.patronById(ticket.patronId);
      const price = PRICES[drink];
      const charged = await this.aws.chargeTab(ticket.patronId, drink, ticket.receiptHandle, price);
      if (!charged) {
        this.event("tabProtected", `Tab protected: ${patron?.plan.name ?? ticket.patronId} was not charged twice`, ticket.patronId);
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
      if (!this.chaosForgetToDelete()) {
        await this.aws.completeOrder(ticket.receiptHandle);
      }
      if (this.ticket?.receiptHandle === ticket.receiptHandle) this.ticket = null;
    } finally {
      this.busy = false;
    }
  }

  // Chaos hooks (milestone 3 fills these in; milestone 2 is sober) --------------

  private pourSeconds(): number {
    return 1.0;
  }

  private walkSeconds(): number {
    return 0.8;
  }

  private chaosWrongDrink(drink: Drink): Drink {
    return drink;
  }

  private chaosDrop(): boolean {
    return false;
  }

  private chaosForgetToDelete(): boolean {
    return false;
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
        slumped: false,
        action,
        targetSeat: this.step?.kind === "serve" ? this.step.seat : null,
        actionProgress: this.step ? Math.min(1, Math.max(0, (t - stepStart) / (this.step.until - stepStart))) : 0,
      },
      patrons,
      ticket,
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
