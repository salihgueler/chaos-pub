import { describe, expect, it } from "vitest";
import { bandFor, isClientMessage, PRICES, BAC_EFFECT, DRINKS } from "../src/index.js";

describe("bandFor", () => {
  it("maps BAC to the four bands at the PRD thresholds", () => {
    expect(bandFor(0)).toBe("sober");
    expect(bandFor(29)).toBe("sober");
    expect(bandFor(30)).toBe("tipsy");
    expect(bandFor(59)).toBe("tipsy");
    expect(bandFor(60)).toBe("drunk");
    expect(bandFor(84)).toBe("drunk");
    expect(bandFor(85)).toBe("wasted");
    expect(bandFor(100)).toBe("wasted");
  });
});

describe("drinks", () => {
  it("prices and BAC effects match the PRD", () => {
    expect(PRICES).toEqual({ beer: 5.5, wine: 7.0, cola: 3.0, water: 0.0 });
    expect(BAC_EFFECT).toEqual({ beer: 15, wine: 25, cola: 0, water: -20 });
    expect(DRINKS).toHaveLength(4);
  });
});

describe("isClientMessage", () => {
  it("accepts known types and rejects junk", () => {
    expect(isClientMessage({ type: "echo", payload: 1 })).toBe(true);
    expect(isClientMessage({ type: "pickUp" })).toBe(true);
    expect(isClientMessage({ type: "act" })).toBe(true);
    expect(isClientMessage({ type: "move", dir: -1 })).toBe(true);
    expect(isClientMessage({ type: "move", dir: 2 })).toBe(false);
    expect(isClientMessage({ type: "takeOrder" })).toBe(false); // protocol 1 verb, gone in D38
    expect(isClientMessage({ type: "nope" })).toBe(false);
    expect(isClientMessage(null)).toBe(false);
    expect(isClientMessage("echo")).toBe(false);
  });
});
