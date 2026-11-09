import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { GetQueueAttributesCommand } from "@aws-sdk/client-sqs";
import { DescribeTableCommand } from "@aws-sdk/client-dynamodb";
import { GetBucketVersioningCommand } from "@aws-sdk/client-s3";
import { ListTargetsByRuleCommand } from "@aws-sdk/client-eventbridge";
import { DescribeAlarmsCommand } from "@aws-sdk/client-cloudwatch";
import { startEmulator, type RunningEmulator } from "./emulator-harness.js";
import { createClients, resolveEmulator, type AwsClients } from "../src/emulator.js";
import { bootstrap, MAX_RECEIVE_COUNT, NAMES, VISIBILITY_TIMEOUT_SECONDS, type Resources } from "../src/bootstrap.js";

let emulator: RunningEmulator;
let aws: AwsClients;
let first: Resources;

beforeAll(async () => {
  emulator = await startEmulator();
  aws = createClients(resolveEmulator({ EMULATOR_PORT: String(emulator.port), EMULATOR_HOME: emulator.home }));
  first = await bootstrap(aws);
}, 30_000);

afterAll(async () => {
  await emulator.stop();
});

describe("bootstrap", () => {
  it("creates all nine resources on a fresh emulator", () => {
    expect(first.list.map((r) => r.name)).toEqual([
      NAMES.walkoutsQueue,
      NAMES.ordersQueue,
      NAMES.announcementsQueue,
      NAMES.tabsTable,
      NAMES.receiptsBucket,
      NAMES.bus,
      NAMES.happyHourRule,
      NAMES.walkoutsAlarm,
    ]);
    expect(first.list.filter((r) => r.kind !== "events.rule" && r.kind !== "cloudwatch.alarm").every((r) => r.created)).toBe(true);
  });

  it("is idempotent: a second run finds everything and creates nothing", async () => {
    const second = await bootstrap(aws);
    expect(second.ordersQueueUrl).toBe(first.ordersQueueUrl);
    const creatable = second.list.filter((r) => r.kind !== "events.rule" && r.kind !== "cloudwatch.alarm");
    expect(creatable.every((r) => !r.created)).toBe(true);
  });

  it("orders queue is FIFO with the PRD visibility timeout and a redrive to the walkouts queue", async () => {
    const r = await aws.sqs.send(
      new GetQueueAttributesCommand({ QueueUrl: first.ordersQueueUrl, AttributeNames: ["All"] }),
    );
    const a = r.Attributes ?? {};
    expect(a.FifoQueue).toBe("true");
    expect(a.ContentBasedDeduplication).toBe("true");
    expect(a.VisibilityTimeout).toBe(String(VISIBILITY_TIMEOUT_SECONDS));
    expect(a.ReceiveMessageWaitTimeSeconds).toBe("5");
    const redrive = JSON.parse(a.RedrivePolicy ?? "{}") as { deadLetterTargetArn?: string; maxReceiveCount?: number | string };
    expect(redrive.deadLetterTargetArn).toContain(NAMES.walkoutsQueue);
    expect(Number(redrive.maxReceiveCount)).toBe(MAX_RECEIVE_COUNT);
  });

  it("tabs table is ACTIVE with patronId as the only key", async () => {
    const d = await aws.dynamo.send(new DescribeTableCommand({ TableName: NAMES.tabsTable }));
    expect(d.Table?.TableStatus).toBe("ACTIVE");
    expect(d.Table?.KeySchema).toEqual([{ AttributeName: "patronId", KeyType: "HASH" }]);
    expect(d.Table?.GlobalSecondaryIndexes ?? []).toHaveLength(0);
  });

  it("receipts bucket has versioning enabled", async () => {
    const v = await aws.s3.send(new GetBucketVersioningCommand({ Bucket: NAMES.receiptsBucket }));
    expect(v.Status).toBe("Enabled");
  });

  it("happy hour rule targets the standard announcements queue (FIFO targets never delivered; on 1.0.265 nothing does, see D39)", async () => {
    const t = await aws.events.send(new ListTargetsByRuleCommand({ Rule: NAMES.happyHourRule, EventBusName: NAMES.bus }));
    const ids = (t.Targets ?? []).map((x) => x.Id).sort();
    expect(ids).toEqual(["announcements"]);
  });

  it("walkouts alarm exists on the ChaosPub namespace", async () => {
    const a = await aws.cloudwatch.send(new DescribeAlarmsCommand({ AlarmNames: [NAMES.walkoutsAlarm] }));
    const alarm = a.MetricAlarms?.[0];
    expect(alarm?.Namespace).toBe(NAMES.metricsNamespace);
    expect(alarm?.MetricName).toBe("Walkouts");
    expect(alarm?.Threshold).toBe(3);
  });
});
