/**
 * Wire protocol between the back office (server/) and the front of house (web/).
 * The server is authoritative: it sends snapshots at 10 Hz plus discrete events,
 * the client sends player actions. Nothing here touches AWS types directly.
 */

export const PROTOCOL_VERSION = 1 as const;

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
}

export interface TicketState {
  readonly orderId: string;
  readonly patronId: string;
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
  /** Seat the bartender is walking to or serving; null when at the taps. */
  readonly targetSeat: number | null;
  /** Fraction 0..1 of the current action already done; drives the walk and pour animation. */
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

export interface Snapshot {
  readonly type: "snapshot";
  readonly tick: number;
  /** Pub clock in minutes since 18:00; 480 is closing (02:00). */
  readonly clockMinutes: number;
  readonly nightSeed: number;
  readonly till: number; // pounds settled
  readonly bartender: BartenderState;
  readonly patrons: readonly PatronState[];
  readonly ticket: TicketState | null;
  readonly offer: OfferState | null;
  readonly spills: readonly SpillState[];
  readonly queueDepth: number;
  readonly queueInFlight: number;
  readonly happyHour: boolean;
  readonly nightOver: boolean;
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
  | { readonly type: "takeOrder" }
  | { readonly type: "serve"; readonly patronId: string }
  | { readonly type: "settle"; readonly patronId: string }
  | { readonly type: "answerOffer"; readonly drink: Drink }
  | { readonly type: "drinkWater" }
  | { readonly type: "happyHour" };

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
    t === "takeOrder" ||
    t === "serve" ||
    t === "settle" ||
    t === "answerOffer" ||
    t === "drinkWater" ||
    t === "happyHour"
  );
}
