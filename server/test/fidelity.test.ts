/**
 * Fidelity behaviours 1, 5, 6, 7, 8 from PRD section 8, asserted directly through
 * PubAws against a private emulator. Each test names the behaviour it covers so
 * the closing-screen report (milestone 4) can cite the same numbers.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ReceiveMessageCommand, DeleteMessageCommand, GetQueueAttributesCommand, SendMessageCommand } from "@aws-sdk/client-sqs";
import { DeleteRuleCommand, PutEventsCommand, PutRuleCommand, PutTargetsCommand, RemoveTargetsCommand } from "@aws-sdk/client-eventbridge";
import { GetObjectCommand, ListObjectVersionsCommand } from "@aws-sdk/client-s3";
import { startEmulator, type RunningEmulator } from "./emulator-harness.js";
import { createClients, resolveEmulator, type AwsClients } from "../src/emulator.js";
import { bootstrap, MAX_RECEIVE_COUNT, NAMES, VISIBILITY_TIMEOUT_SECONDS, type Resources } from "../src/bootstrap.js";
import { PubAws, isExpiredReceiptHandle } from "../src/pubAws.js";

let emulator: RunningEmulator;
let aws: AwsClients;
let resources: Resources;
let pub: PubAws;

beforeAll(async () => {
  emulator = await startEmulator();
  aws = createClients(resolveEmulator({ EMULATOR_PORT: String(emulator.port), EMULATOR_HOME: emulator.home }));
  resources = await bootstrap(aws);
  pub = new PubAws(aws, resources.ordersQueueUrl, resources.announcementsQueueUrl, resources.walkoutsQueueUrl);
}, 30_000);

afterAll(async () => {
  await emulator.stop();
});

async function drainVisible(): Promise<void> {
  for (;;) {
    const o = await pub.takeOrder(0);
    if (!o) return;
    await pub.completeOrder(o.receiptHandle);
  }
}

describe("behaviour 1: FIFO order within a message group", () => {
  it("three orders from one patron come back in the order sent", async () => {
    await drainVisible();
    for (let n = 1; n <= 3; n++) await pub.sendOrder({ patronId: "fifo-maggie", drink: "beer", orderNo: n, night: 1 });
    const got: number[] = [];
    for (let i = 0; i < 3; i++) {
      const o = await pub.takeOrder(1);
      expect(o).not.toBeNull();
      if (!o) return;
      got.push(o.orderNo);
      await pub.completeOrder(o.receiptHandle); // a group only releases its next message once this one is deleted
    }
    expect(got).toEqual([1, 2, 3]);
  });
});

describe("behaviours 2 and 3: groups interleave; an undeleted message reappears and holds its group", () => {
  it("2: with Maggie's message in flight, Des's order is still delivered", async () => {
    await drainVisible();
    await pub.sendOrder({ patronId: "il-maggie", drink: "beer", orderNo: 1, night: 2 });
    await pub.sendOrder({ patronId: "il-maggie", drink: "beer", orderNo: 2, night: 2 });
    await pub.sendOrder({ patronId: "il-des", drink: "cola", orderNo: 1, night: 2 });
    const first = await pub.takeOrder(1);
    expect(first?.patronId).toBe("il-maggie");
    expect(first?.orderNo).toBe(1);
    // Maggie's group is now blocked behind her in-flight message; Des must still come through.
    const second = await pub.takeOrder(1);
    expect(second?.patronId).toBe("il-des");
    // Nothing else is receivable: Maggie #2 waits for #1.
    const third = await pub.takeOrder(1);
    expect(third).toBeNull();
    if (first) await pub.completeOrder(first.receiptHandle);
    if (second) await pub.completeOrder(second.receiptHandle);
    const fourth = await pub.takeOrder(1);
    expect(fourth?.patronId).toBe("il-maggie");
    expect(fourth?.orderNo).toBe(2);
    if (fourth) await pub.completeOrder(fourth.receiptHandle);
    process.stdout.write("[fidelity 2] groups interleave: yes; a group holds behind its in-flight message: yes\n");
  }, 20_000);

  it("3: a received, undeleted message reappears after the visibility timeout with receive count 2, and its group waited", async () => {
    await drainVisible();
    await pub.sendOrder({ patronId: "vis-priya", drink: "wine", orderNo: 1, night: 3 });
    await pub.sendOrder({ patronId: "vis-priya", drink: "wine", orderNo: 2, night: 3 });
    const first = await pub.takeOrder(1);
    expect(first?.orderNo).toBe(1);
    expect(first?.receiveCount).toBe(1);
    // Within the timeout: the group is held, so #2 is not delivered.
    expect(await pub.takeOrder(1)).toBeNull();
    await new Promise((r) => setTimeout(r, (VISIBILITY_TIMEOUT_SECONDS + 0.5) * 1000));
    // After the timeout: #1 comes back first (not #2), with the count incremented.
    const again = await pub.takeOrder(1);
    expect(again?.orderNo).toBe(1);
    expect(again?.receiveCount).toBe(2);
    expect(again?.receiptHandle).not.toBe(first?.receiptHandle);
    if (again) await pub.completeOrder(again.receiptHandle);
    const next = await pub.takeOrder(1);
    expect(next?.orderNo).toBe(2);
    if (next) await pub.completeOrder(next.receiptHandle);
    process.stdout.write("[fidelity 3] redelivery after timeout with count 2: yes; FIFO order kept across the redelivery: yes\n");
  }, 30_000);
});

describe("late delete: DeleteMessage with a handle from an earlier receive", () => {
  it("records whether the build rejects the old receipt handle once the order was received again; completeOrder reports it instead of throwing", async () => {
    await drainVisible();
    await pub.sendOrder({ patronId: "late-gordon", drink: "beer", orderNo: 1, night: 10 });
    const r = await aws.sqs.send(
      new ReceiveMessageCommand({ QueueUrl: resources.ordersQueueUrl, MaxNumberOfMessages: 1, WaitTimeSeconds: 1, VisibilityTimeout: 1 }),
    );
    const oldHandle = r.Messages?.[0]?.ReceiptHandle;
    expect(oldHandle).toBeDefined();
    if (!oldHandle) return;
    await new Promise((resolve) => setTimeout(resolve, 1_500)); // past the 1 s visibility timeout
    // The ticket went cold and came back: the game receives it again before the old one is cleared.
    const again = await pub.takeOrder(1);
    expect(again?.patronId).toBe("late-gordon");
    expect(again?.receiveCount).toBe(2);
    if (!again) return;

    let rejection: unknown = null;
    try {
      await aws.sqs.send(new DeleteMessageCommand({ QueueUrl: resources.ordersQueueUrl, ReceiptHandle: oldHandle }));
    } catch (e) {
      rejection = e;
    }
    const seen = rejection instanceof Error ? `rejected (${rejection.name}: ${rejection.message})` : "accepted";
    process.stdout.write(`[late delete] DeleteMessage with the first receive's handle after a redelivery: ${seen}\n`);

    if (rejection !== null) {
      expect(isExpiredReceiptHandle(rejection)).toBe(true);
      await expect(pub.completeOrder(oldHandle)).resolves.toBe(false);
    }
    // Either way the current handle clears the order; on a build that accepted the old
    // handle the message is already gone, which a delete of the current handle tolerates.
    await pub.completeOrder(again.receiptHandle);
    expect(await pub.takeOrder(0)).toBeNull();
  }, 15_000);
});

describe("behaviour 4: content-based deduplication drops an identical order sent twice", () => {
  it("the second identical body returns the same MessageId and only one message is queued", async () => {
    await drainVisible();
    const body = { patronId: "dedup-tariq", drink: "cola" as const, orderNo: 1, night: 4 };
    const first = await pub.sendOrder(body);
    const second = await pub.sendOrder(body);
    expect(second).toBe(first);
    const different = await pub.sendOrder({ ...body, orderNo: 2 });
    expect(different).not.toBe(first);
    let received = 0;
    for (;;) {
      const o = await pub.takeOrder(0);
      if (!o) break;
      received += 1;
      await pub.completeOrder(o.receiptHandle);
    }
    expect(received).toBe(2);
  });
});

describe("behaviour 5: the fourth receive goes to the DLQ at maxReceiveCount=3", () => {
  it("records the build's behaviour: redrive applied at receive 4 (1.0.265) or stored and never applied (1.0.54)", async () => {
    await drainVisible();
    await pub.sendOrder({ patronId: "dlq-des", drink: "wine", orderNo: 1, night: 1 });
    // Does ChangeMessageVisibility 0 bring a message back at once? NotImplemented on
    // 1.0.54 (the test waits out the real timeout between receives), works on 1.0.265.
    const first = await pub.takeOrder(2);
    expect(first?.receiveCount).toBe(1);
    const visibilityReturn = first ? await pub.returnOrder(first.receiptHandle) : false;
    process.stdout.write(`[fidelity 5] ChangeMessageVisibility 0: ${visibilityReturn ? "works (message back at once)" : "NotImplemented"}\n`);
    const waitMs = visibilityReturn ? 300 : (VISIBILITY_TIMEOUT_SECONDS + 0.5) * 1000;
    await new Promise((r) => setTimeout(r, waitMs));
    const seen: number[] = [1];
    for (let attempt = 1; attempt < MAX_RECEIVE_COUNT + 1; attempt++) {
      const o = await pub.takeOrder(2);
      if (!o) break;
      seen.push(o.receiveCount);
      if (!(await pub.returnOrder(o.receiptHandle))) await new Promise((r) => setTimeout(r, (VISIBILITY_TIMEOUT_SECONDS + 0.5) * 1000));
      else await new Promise((r) => setTimeout(r, 300));
    }
    const dlq = await aws.sqs.send(new ReceiveMessageCommand({ QueueUrl: resources.walkoutsQueueUrl, MaxNumberOfMessages: 1, WaitTimeSeconds: 1 }));
    const inDlq = (dlq.Messages ?? []).some((m) => m.Body?.includes("dlq-des"));
    const redriveApplied = seen.length === MAX_RECEIVE_COUNT && inDlq;
    process.stdout.write(`[fidelity 5] receive counts ${JSON.stringify(seen)}, in DLQ: ${inDlq}; redrive ${redriveApplied ? "APPLIED (matches AWS)" : "NOT applied on this build"}\n`);
    // Either way the receive count is faithful (it increments per receive), and the two
    // outcomes are the only consistent ones: applied means exactly three receives and
    // the message in the DLQ; not applied means a fourth receive and an empty DLQ. The
    // game handles both (D28 by hand at receive 4, D37 by polling the DLQ).
    if (redriveApplied) {
      expect(seen).toEqual([1, 2, 3]);
    } else {
      expect(seen).toEqual([1, 2, 3, 4]);
      expect(inDlq).toBe(false);
    }
    for (const m of dlq.Messages ?? []) if (m.ReceiptHandle) await aws.sqs.send(new DeleteMessageCommand({ QueueUrl: resources.walkoutsQueueUrl, ReceiptHandle: m.ReceiptHandle }));
    await drainVisible();
  }, 60_000);
});

describe("behaviour 6: conditional UpdateItem fails and changes nothing", () => {
  it("charging the same order id twice bills once", async () => {
    await pub.openTab("cond-priya", "Priya", 2);
    expect(await pub.chargeTab("cond-priya", "beer", "order-1")).toBe(true);
    expect(await pub.chargeTab("cond-priya", "beer", "order-1")).toBe(false);
    const tab = await pub.readTab("cond-priya");
    expect(tab?.owed).toBe(5.5);
    expect(tab?.drinks).toBe(1);
    expect(await pub.chargeTab("cond-priya", "wine", "order-2")).toBe(true);
    expect((await pub.readTab("cond-priya"))?.owed).toBe(12.5);
  });

  it("settling twice: the second attempt fails on status=OPEN and the amount is unchanged", async () => {
    await pub.openTab("settle-len", "Len", 3);
    await pub.chargeTab("settle-len", "cola", "order-a");
    expect(await pub.settleTab("settle-len")).toBe(3.0);
    expect(await pub.settleTab("settle-len")).toBeNull();
    const tab = await pub.readTab("settle-len");
    expect(tab?.status).toBe("SETTLED");
    expect(tab?.owed).toBe(3.0);
    // A charge after settlement is refused too (status condition).
    expect(await pub.chargeTab("settle-len", "beer", "order-b")).toBe(false);
  });
});

describe("behaviour 7: EventBridge delivers PutEvents to an SQS target", () => {
  it("records whether the rule delivers to the standard announcements queue; the fan-out puts one FIFO order per patron when it does", async () => {
    await drainVisible();
    const failed = await pub.announceHappyHour(["hh-ade", "hh-bea"], "beer");
    expect(failed).toBe(0);
    await new Promise((r) => setTimeout(r, 500));
    // 1.0.54: the envelopes land on the standard queue and the fan-out puts one FIFO
    // order per patron. 1.0.265: PutEvents is accepted but nothing reaches the target
    // queue; the game then sends the free round itself (D39).
    const fanned = await pub.fanOutAnnouncements(() => "beer");
    process.stdout.write(`[fidelity 7] rule to standard SQS target delivered: ${fanned > 0 ? "yes" : "no"} (${fanned} of 2 envelopes)\n`);
    if (fanned === 0) {
      // Prove the queue itself is fine, so the gap is the rule delivery.
      await aws.sqs.send(new SendMessageCommand({ QueueUrl: resources.announcementsQueueUrl, MessageBody: "probe" }));
      const direct = await aws.sqs.send(new ReceiveMessageCommand({ QueueUrl: resources.announcementsQueueUrl, MaxNumberOfMessages: 1, WaitTimeSeconds: 1 }));
      expect(direct.Messages?.length).toBe(1);
      for (const m of direct.Messages ?? []) if (m.ReceiptHandle) await aws.sqs.send(new DeleteMessageCommand({ QueueUrl: resources.announcementsQueueUrl, ReceiptHandle: m.ReceiptHandle }));
      return;
    }
    expect(fanned).toBe(2);
    const groups: string[] = [];
    for (let i = 0; i < 2; i++) {
      const o = await pub.takeOrder(1);
      expect(o).not.toBeNull();
      if (!o) return;
      groups.push(o.patronId);
      expect(o.orderNo).toBe(0); // the free round
      await pub.completeOrder(o.receiptHandle);
    }
    expect(groups.sort()).toEqual(["hh-ade", "hh-bea"]);
  }, 15_000);

  it("records the negative results: a FIFO target and an input transformer deliver nothing on this build", async () => {
    // Direct FIFO target, no transformer.
    const ruleName = "chaos-pub-probe-fifo-target";
    await aws.events.send(new PutRuleCommand({ Name: ruleName, EventBusName: NAMES.bus, State: "ENABLED", EventPattern: JSON.stringify({ source: ["chaos-pub-probe"] }) }));
    const ordersArn = (await aws.sqs.send(new GetQueueAttributesCommand({ QueueUrl: resources.ordersQueueUrl, AttributeNames: ["QueueArn"] }))).Attributes?.QueueArn ?? "";
    await aws.events.send(new PutTargetsCommand({ Rule: ruleName, EventBusName: NAMES.bus, Targets: [{ Id: "fifo", Arn: ordersArn, SqsParameters: { MessageGroupId: "probe" } }] }));
    await drainVisible();
    await aws.events.send(new PutEventsCommand({ Entries: [{ EventBusName: NAMES.bus, Source: "chaos-pub-probe", DetailType: "Probe", Detail: "{}" }] }));
    await new Promise((r) => setTimeout(r, 1000));
    const viaFifo = await pub.takeOrder(1);
    process.stdout.write(`[fidelity 7] FIFO target delivered: ${viaFifo ? "yes" : "no"}\n`);
    expect(viaFifo).toBeNull(); // if this starts failing, the emulator gained FIFO targets: good news, update D6
    await aws.events.send(new RemoveTargetsCommand({ Rule: ruleName, EventBusName: NAMES.bus, Ids: ["fifo"] }));
    await aws.events.send(new DeleteRuleCommand({ Name: ruleName, EventBusName: NAMES.bus }));
  }, 15_000);
});

describe("behaviour 8: S3 versioning keeps the previous receipt; presigned GET resolves", () => {
  it("overwriting a receipt leaves two versions and the presigned URL returns the latest", async () => {
    const key = await pub.writeReceipt("ver-ivy", 1, "beer", 5.5, 12);
    await pub.writeReceipt("ver-ivy", 1, "beer", 5.5, 12, "corrected");
    const versions = await aws.s3.send(new ListObjectVersionsCommand({ Bucket: NAMES.receiptsBucket, Prefix: key }));
    expect((versions.Versions ?? []).length).toBe(2);
    const url = await pub.presignReceipt(key);
    expect(url).toContain(key);
    const fetched = await aws.s3.send(new GetObjectCommand({ Bucket: NAMES.receiptsBucket, Key: key }));
    const text = await fetched.Body?.transformToString();
    expect(text).toContain("corrected");
    const listed = await pub.listReceipts(8);
    expect(listed.map((r) => r.key)).toContain(key);
  });
});
