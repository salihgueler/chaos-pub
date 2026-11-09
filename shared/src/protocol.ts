/**
 * Wire protocol between the back office (server/) and the front of house (web/).
 * The server is authoritative: it sends snapshots at 10 Hz plus discrete events,
 * the client sends player actions. Nothing here touches AWS types directly.
 */

export const PROTOCOL_VERSION = 2 as const; // D38: move, pickUp, act replace takeOrder and serve

export type Drink = "beer" | "wine" | "cola" | "water";

export const DRINKS: readonly Drink[] = ["beer", "wine", "cola", "water"] as const;

export const PRICES: Readonly<Record<Drink, number>> = {
  beer: 5.5,
  wine: 7.0,
  cola: 3.0,
  water: 0.0,
};

/** BAC change for the bartender when they drink one. */
export const BAC_EFFECT: Readonly<Record<Drink, number>> = {
  beer: 15,
  wine: 25,
  cola: 0,
  water: -20,
};

export type BacBand = "sober" | "tipsy" | "drunk" | "wasted";

export type PatronMood = "waiting" | "content" | "impatient" | "leaving";

export type Hat = "flatcap" | "beanie" | "none";

/** Where a patron is looking (character design 6.4); the client turns the head and pupils. */
export type PatronLook = "bartender" | "glass" | "ticket" | "room";

export interface PatronState {
  readonly id: string;
  readonly name: string;
  readonly seat: number; // 0..4, left to right from the bartender's side
  readonly coat: string; // hex colour
  readonly hat: Hat;
  readonly mood: PatronMood;
  readonly wantsToPay: boolean;
  readonly drinks: number; // served so far
  readonly owed: number; // pounds, from the tab item
  /** Current speech bubble, if any; `red` once patience has run out. */
  readonly bubble: { readonly drink: Drink; readonly orderNo: number; readonly red: boolean } | null;
  readonly look: PatronLook;
  /** The glass in front of them: the last drink served, until they order again or leave. */
  readonly holding: Drink | null;
  /** Pub-clock seconds when the last drink landed; the client plays the first sip from it. */
  readonly servedAt: number | null;
  /** A reaction to the bartender's chaos (character design 6.5), present for its first 3 seconds with its age. */
  readonly lastEvent: { readonly kind: PatronReaction; readonly age: number } | null;
}

/**
 * How a patron reacts to a chaos event: everyone flinches at a drop and one laughs;
 * the recipient of a wrong drink holds it out; a slump gets stares and two gasps; the
 * nearest leans back from a waking bartender; a forgotten order earns a shrug.
 */
export type PatronReaction = "flinch" | "laugh" | "wrongDrink" | "stare" | "gasp" | "leanBack" | "shrug";

export interface TicketState {
  readonly orderId: string;
  readonly patronId: string;
  /** Stool the patron sits at: where the ticket lies on the bar until it is picked up. */
  readonly seat: number;
  /** The patron's order number tonight, matching their bubble; 0 is a happy-hour free round. */
  readonly orderNo: number;
  readonly drink: Drink;
  readonly receiveCount: number;
  /** Fraction 0..1 of the visibility timeout already elapsed; drives the draining ring. */
  readonly visibilityElapsed: number;
}

export type BartenderAction = "idle" | "pouring" | "serving" | "drinking";

export interface BartenderState {
  readonly bac: number; // 0..100
  readonly band: BacBand;
  readonly holding: Drink | null;
  readonly slumped: boolean;
  /** Seconds left in the slump, 0 when upright. */
  readonly slumpRemaining: number;
  readonly action: BartenderAction;
  /** Stool the bartender stands in front of (0..4). Left and Right move it one stool at a time. */
  readonly stand: number;
  /** True for a moment after a step: actions are refused until the walk is done. */
  readonly walking: boolean;
  /** Fraction 0..1 of the current action already done; drives the pour animation. */
  readonly actionProgress: number;
}

/** A patron's "one for yourself" (PRD 6.4): open until answered. */
export interface OfferState {
  readonly patronId: string;
  readonly patronName: string;
  readonly openedAt: number; // tick time in seconds
}

/** A dark disc on the floor that fades (PRD section 3). */
export interface SpillState {
  readonly id: string;
  readonly seat: number;
  readonly age: number; // seconds since the drop
}

/** One frame on the polaroid wall (PRD 6.7): the newest receipts from S3. */
export interface ReceiptFrame {
  readonly key: string;
  readonly patronId: string;
  readonly patronName: string;
  readonly drink: Drink;
  readonly price: number;
  readonly bartenderBac: number;
  readonly servedAt: string;
  /** More than one version exists: a corrected receipt, shown with a little tear. */
  readonly corrected: boolean;
  /** Same-origin path the browser fetches (the Vite proxy forwards it to the emulator's presigned URL). */
  readonly href: string;
}

export type AlarmState = "OK" | "ALARM" | "INSUFFICIENT_DATA" | "UNKNOWN";

/** PRD 6.8: the scoreboard comes from CloudWatch, not memory. */
export interface CloudWatchView {
  readonly alarm: AlarmState;
  readonly alarmReason: string;
  /** Sum of each metric over the last minute as CloudWatch reports it, or null if the read failed. */
  readonly lastMinute: Readonly<Record<string, number>> | null;
  readonly readAt: number;
}

export interface HappyHourState {
  readonly active: boolean;
  readonly endsAt: number; // pub clock minutes
  readonly used: boolean;
  /**
   * How the free round reached the queue; a finding for the emulator team.
   * `fallback-fanout`: the rule delivered to the standard queue and the back office fanned out (1.0.54).
   * `direct`: the rule delivered nothing, so the back office sent the round itself (1.0.265).
   * `none`: not rung yet.
   */
  readonly path: "fallback-fanout" | "direct" | "none";
  readonly delivered: number;
}

/** What the running build was observed to do; null until the night exercised that path. */
export interface Observations {
  /** SQS moved an order to the DLQ itself (true) or the game had to at receive 4 (false). */
  readonly redriveApplied: boolean | null;
  /** ChangeMessageVisibility 0 worked (true) or answered NotImplemented (false). */
  readonly visibilityReturn: boolean | null;
  /** PurgeQueue worked (true) or the drain fell back to receive-and-delete (false). */
  readonly purgeQueue: boolean | null;
  /** The EventBridge rule delivered to its standard SQS target (true) or nothing arrived (false). */
  readonly ruleDelivered: boolean | null;
}

/** PRD 6.9: what the closing screen shows. */
export interface ClosingSummary {
  readonly till: number;
  readonly breakages: number;
  readonly walkouts: number;
  readonly leftWithoutPaying: number; // walkouts queue depth, read from SQS
  readonly receiptsOnWall: number; // counted from S3
  readonly drained: number; // orders cleared at close
  /** PurgeQueue when the build has it, receive-and-delete otherwise. */
  readonly drainedBy: "purge" | "receive-and-delete";
  readonly openTabsSettled: number;
  readonly score: number;
  readonly fidelity: FidelityReport;
}

export type FidelityVerdict = "matches" | "differs" | "not-implemented" | "unverified";

export interface FidelityItem {
  readonly id: number;
  readonly title: string;
  readonly verdict: FidelityVerdict;
  readonly note: string;
}

export interface FidelityReport {
  readonly build: string;
  readonly items: readonly FidelityItem[];
  readonly matched: number;
  readonly total: number;
}

export interface Snapshot {
  readonly type: "snapshot";
  readonly tick: number;
  /** Pub clock in minutes since 18:00; 480 is closing (02:00). */
  readonly clockMinutes: number;
  readonly nightSeed: number;
  readonly till: number; // pounds settled
  readonly bartender: BartenderState;
  readonly patrons: readonly PatronState[];
  /** Orders received from the queue and lying on the bar in front of their patrons, not yet picked up. */
  readonly rail: readonly TicketState[];
  /** The one ticket in the bartender's hand. */
  readonly ticket: TicketState | null;
  readonly offer: OfferState | null;
  readonly spills: readonly SpillState[];
  readonly queueDepth: number;
  readonly queueInFlight: number;
  readonly happyHour: HappyHourState;
  readonly wall: readonly ReceiptFrame[];
  readonly cloudwatch: CloudWatchView;
  readonly closing: ClosingSummary | null;
  readonly nightOver: boolean;
  /** PRD 6.12: autopilot bartender and a new night 15 s after closing. */
  readonly booth: { readonly on: boolean; readonly nextNightIn: number | null };
  readonly metrics: {
    readonly drinksServed: number;
    readonly redeliveries: number;
    readonly spills: number;
    readonly walkouts: number;
    readonly tabsSettled: number;
  };
}

export interface HelloEvent {
  readonly type: "hello";
  readonly protocol: typeof PROTOCOL_VERSION;
  readonly emulator: { readonly build: string; readonly port: number };
  readonly resources: readonly { readonly kind: string; readonly name: string; readonly arn: string }[];
}

export interface EchoEvent {
  readonly type: "echo";
  readonly payload: unknown;
  readonly receivedAt: number;
}

export interface ErrorEvent {
  readonly type: "error";
  readonly message: string;
}

export type GameEventKind =
  | "orderTaken"
  | "redelivered"
  | "nothingWaiting"
  | "handsFull"
  | "served"
  | "tabProtected"
  | "ticketExpired"
  | "settled"
  | "alreadySettled"
  | "walkout"
  | "arrived"
  | "offer"
  | "drank"
  | "wrongDrink"
  | "dropped"
  | "forgot"
  | "slump"
  | "wake"
  | "water"
  | "happyHour"
  | "closing"
  | "info";

/** A discrete thing that happened, for toasts and sounds; state itself travels in snapshots. */
export interface GameEvent {
  readonly type: "event";
  readonly kind: GameEventKind;
  readonly text: string;
  readonly patronId?: string;
  readonly at: number;
}

export type ServerMessage = Snapshot | HelloEvent | EchoEvent | ErrorEvent | GameEvent;

export type ClientMessage =
  | { readonly type: "echo"; readonly payload: unknown }
  /** Left or Right: one stool along the bar. */
  | { readonly type: "move"; readonly dir: -1 | 1 }
  /** Space: pick up the ticket lying in front of the patron you stand at. */
  | { readonly type: "pickUp" }
  /** Enter: serve the patron in front of you if their ticket is in your hand, or settle them if they hold a bill. */
  | { readonly type: "act" }
  /** Click a patron: walk to them, then settle if they hold a bill. */
  | { readonly type: "settle"; readonly patronId: string }
  | { readonly type: "answerOffer"; readonly drink: Drink }
  | { readonly type: "drinkWater" }
  | { readonly type: "happyHour" }
  | { readonly type: "booth"; readonly on: boolean };

export function bandFor(bac: number): BacBand {
  if (bac >= 85) return "wasted";
  if (bac >= 60) return "drunk";
  if (bac >= 30) return "tipsy";
  return "sober";
}

export function isClientMessage(value: unknown): value is ClientMessage {
  if (typeof value !== "object" || value === null || !("type" in value)) return false;
  const t = (value as { type: unknown }).type;
  return (
    t === "echo" ||
    (t === "move" && "dir" in value && ((value as { dir: unknown }).dir === 1 || (value as { dir: unknown }).dir === -1)) ||
    t === "pickUp" ||
    t === "act" ||
    t === "settle" ||
    t === "answerOffer" ||
    t === "drinkWater" ||
    t === "happyHour" ||
    t === "booth"
  );
}
