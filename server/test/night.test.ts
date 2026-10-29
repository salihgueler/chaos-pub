import { describe, expect, it } from "vitest";
import { Rng } from "../src/sim/rng.js";
import { NIGHT, chooseDrink, planNight, realToPubMinutes } from "../src/sim/night.js";

describe("Rng", () => {
  it("is deterministic for a seed and uniform-ish", () => {
    const a = new Rng(42);
    const b = new Rng(42);
    const seqA = Array.from({ length: 5 }, () => a.next());
    const seqB = Array.from({ length: 5 }, () => b.next());
    expect(seqA).toEqual(seqB);
    const r = new Rng(7);
    const mean = Array.from({ length: 2000 }, () => r.next()).reduce((s, v) => s + v, 0) / 2000;
    expect(mean).toBeGreaterThan(0.45);
    expect(mean).toBeLessThan(0.55);
  });

  it("weighted picks follow the weights", () => {
    const r = new Rng(3);
    const counts = { beer: 0, wine: 0, cola: 0, water: 0 };
    for (let i = 0; i < 4000; i++) counts[r.weighted({ beer: 50, wine: 25, cola: 20, water: 5 })] += 1;
    expect(counts.beer).toBeGreaterThan(counts.wine);
    expect(counts.wine).toBeGreaterThan(counts.water);
    expect(counts.water).toBeGreaterThan(100);
  });
});

describe("planNight", () => {
  it("seats 12 to 14 named patrons wanting 2 to 3 drinks, same plan for the same seed", () => {
    const plan = planNight(42);
    expect(plan.length).toBeGreaterThanOrEqual(NIGHT.patronsMin);
    expect(plan.length).toBeLessThanOrEqual(NIGHT.patronsMax);
    expect(new Set(plan.map((p) => p.name)).size).toBe(plan.length);
    for (const p of plan) {
      expect(p.drinksWanted).toBeGreaterThanOrEqual(2);
      expect(p.drinksWanted).toBeLessThanOrEqual(3);
      expect(p.patienceSeconds).toBeGreaterThanOrEqual(12);
      expect(p.patienceSeconds).toBeLessThanOrEqual(20);
    }
    expect(planNight(42)).toEqual(plan);
    expect(planNight(43)).not.toEqual(plan);
  });

  it("arrivals are sorted, start within ten seconds and stop by 01:00", () => {
    for (const seed of [1, 42, 999, 31337]) {
      const arrivals = planNight(seed).map((p) => p.arrivalSeconds);
      expect(arrivals[0]).toBeLessThanOrEqual(10);
      expect([...arrivals].sort((a, b) => a - b)).toEqual(arrivals);
      const last = arrivals[arrivals.length - 1] ?? 0;
      expect(realToPubMinutes(last)).toBeLessThanOrEqual(NIGHT.lastArrivalPubMinute);
    }
  });

  it("arrivals cluster around 22:00", () => {
    // Across many seeds, more patrons arrive in the 21:00-23:00 window than in 18:00-20:00.
    let peak = 0;
    let early = 0;
    for (let seed = 0; seed < 60; seed++) {
      for (const p of planNight(seed)) {
        const m = realToPubMinutes(p.arrivalSeconds);
        if (m >= 180 && m < 300) peak += 1;
        if (m < 120) early += 1;
      }
    }
    expect(peak).toBeGreaterThan(early);
  });
});

describe("chooseDrink", () => {
  it("deviates from the favourite about 30 percent of the time", () => {
    const r = new Rng(11);
    let deviations = 0;
    for (let i = 0; i < 3000; i++) if (chooseDrink(r, "beer") !== "beer") deviations += 1;
    expect(deviations / 3000).toBeGreaterThan(0.25);
    expect(deviations / 3000).toBeLessThan(0.35);
  });
});
