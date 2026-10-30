/**
 * The night's fixed numbers (PRD 6.1 to 6.4) and the patron roster. Pure: no AWS,
 * no timers. The scheduler produces arrival times once per night from the seed so
 * `npm run night -- --seed 42` replays the same crowd.
 */
import type { Drink, Hat } from "@chaos-pub/shared";
import { Rng } from "./rng.js";

/** Night length is a setting (D4); PUB_NIGHT_SECONDS overrides the 4-minute default, for booths and tests. */
export const NIGHT = {
  realSeconds: Number.parseInt(process.env.PUB_NIGHT_SECONDS ?? "240", 10),
  pubMinutes: 480, // 18:00 to 02:00
  stools: 5,
  patronsMin: 12,
  patronsMax: 14,
  drinksMin: 2,
  drinksMax: 3,
  patienceMinSeconds: 12,
  patienceMaxSeconds: 20,
  /** Nobody new after 01:00. */
  lastArrivalPubMinute: 420,
  /** Peak of arrivals at 22:00. */
  peakPubMinute: 240,
  /** Seconds a patron waits between finishing one drink and ordering the next. */
  sipSecondsMin: 6,
  sipSecondsMax: 12,
  /** Seconds after the first sit-down before the first order. */
  firstOrderDelaySeconds: 2,
  offerEverySeconds: Number.parseInt(process.env.PUB_OFFER_SECONDS ?? "25", 10), // PUB_OFFER_SECONDS: faster offers, for checking the drunk tiers
  bacDecayPerSecond: 0.25,
} as const;

export const NAMES = ["Maggie", "Des", "Priya", "Len", "Ade", "Florence", "Tariq", "Bea", "Gordon", "Ivy", "Kwame", "Sheila", "Ronnie", "Nell"] as const;

export const COATS = ["#7a4b2a", "#2f4a6b", "#5c6b3a", "#8a3b4a", "#3f3f5c", "#a0763a", "#4a6b63", "#6b4a7a"] as const;

export const HATS: readonly Hat[] = ["flatcap", "beanie", "none"] as const;

export const FAVOURITE_WEIGHTS: Readonly<Record<Drink, number>> = { beer: 50, wine: 25, cola: 20, water: 5 };

export const DEVIATION_CHANCE = 0.3;

export function pubMinutesToReal(pubMinutes: number): number {
  return (pubMinutes / NIGHT.pubMinutes) * NIGHT.realSeconds;
}

export function realToPubMinutes(realSeconds: number): number {
  return Math.min(NIGHT.pubMinutes, (realSeconds / NIGHT.realSeconds) * NIGHT.pubMinutes);
}

export interface PatronPlan {
  readonly id: string;
  readonly name: string;
  readonly coat: string;
  readonly hat: Hat;
  readonly favourite: Drink;
  readonly patienceSeconds: number;
  readonly drinksWanted: number;
  /** Real seconds after the night starts when they walk in (they may queue for a stool). */
  readonly arrivalSeconds: number;
}

/**
 * Arrival times: a triangular curve peaking at 22:00 and ending at 01:00, sampled
 * by inversion so the crowd is dense around the peak. Sorted ascending.
 */
export function planNight(seed: number): readonly PatronPlan[] {
  const rng = new Rng(seed);
  const count = rng.int(NIGHT.patronsMin, NIGHT.patronsMax);
  const names = rng.shuffle(NAMES).slice(0, count);
  const peak = NIGHT.peakPubMinute;
  const end = NIGHT.lastArrivalPubMinute;
  const arrivals = names.map(() => {
    const u = rng.next();
    const f = peak / end;
    const minute = u < f ? Math.sqrt(u * end * peak) : end - Math.sqrt((1 - u) * end * (end - peak));
    return pubMinutesToReal(minute);
  });
  arrivals.sort((a, b) => a - b);
  // The first patron walks in within the first ten seconds so the bar is never empty at open.
  const first = arrivals[0];
  if (first !== undefined && first > 10) arrivals[0] = rng.range(3, 10);
  arrivals.sort((a, b) => a - b);

  return names.map((name, i) => ({
    id: `p${i + 1}-${name.toLowerCase()}`,
    name,
    coat: COATS[i % COATS.length] ?? "#7a4b2a",
    hat: rng.pick(HATS),
    favourite: rng.weighted(FAVOURITE_WEIGHTS),
    patienceSeconds: rng.range(NIGHT.patienceMinSeconds, NIGHT.patienceMaxSeconds),
    drinksWanted: rng.int(NIGHT.drinksMin, NIGHT.drinksMax),
    arrivalSeconds: arrivals[i] ?? 0,
  }));
}

export function chooseDrink(rng: Rng, favourite: Drink): Drink {
  if (rng.next() >= DEVIATION_CHANCE) return favourite;
  const others = (Object.keys(FAVOURITE_WEIGHTS) as Drink[]).filter((d) => d !== favourite);
  return rng.pick(others);
}
