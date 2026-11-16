/**
 * Serving a drink: the bartender takes an order off the queue, charges the tab,
 * and clears the ticket.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PRICES } from "@chaos-pub/shared";
import { chargeKey, type PubAws, type ReceivedOrder } from "../src/pubAws.js";
import { testPub, type TestPub } from "./support/testPub.js";

let env: TestPub;
let pub: PubAws;
const night = Date.now() % 1_000_000;

beforeAll(async () => {
  env = await testPub();
  pub = env.pub;
}, 120_000);

afterAll(async () => {
  await env.cleanup();
}, 120_000);

/** Wait until the queue hands us an order, for up to `seconds`. */
async function nextOrder(seconds = 20): Promise<ReceivedOrder> {
  const deadline = Date.now() + seconds * 1000;
  while (Date.now() < deadline) {
    const order = await pub.takeOrder(1);
    if (order) return order;
  }
  throw new Error(`no order arrived within ${seconds} s`);
}

describe("serving a drink", () => {
  it("charges the tab once and clears the ticket", async () => {
    await pub.openTab("bea", "Bea", 1);
    await pub.sendOrder({ patronId: "bea", drink: "beer", orderNo: 1, night });

    const order = await nextOrder();
    expect(await pub.chargeTab(order.patronId, order.drink, chargeKey(order))).toBe(true);
    expect(await pub.completeOrder(order.receiptHandle)).toBe(true);

    const tab = await pub.readTab("bea");
    expect(tab?.drinks).toBe(1);
    expect(tab?.owed).toBe(PRICES.beer);
  }, 60_000);

  it("charges once when the bartender forgets to clear the ticket and the order comes back", async () => {
    await pub.openTab("sam", "Sam", 2);
    await pub.sendOrder({ patronId: "sam", drink: "beer", orderNo: 1, night });

    // First delivery: serve and charge, but forget to delete the message.
    const first = await nextOrder();
    expect(await pub.chargeTab(first.patronId, first.drink, chargeKey(first))).toBe(true);

    // The visibility timeout runs out, so the queue delivers the same order again.
    const again = await nextOrder();
    expect(again.messageId).toBe(first.messageId);

    // Serving it again must not charge Sam a second time.
    expect(await pub.chargeTab(again.patronId, again.drink, chargeKey(again))).toBe(false);
    await pub.completeOrder(again.receiptHandle);

    const tab = await pub.readTab("sam");
    expect(tab?.drinks).toBe(1);
    expect(tab?.owed).toBe(PRICES.beer);
  }, 60_000);
});
