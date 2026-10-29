/**
 * Creates every AWS resource in PRD section 5 if it does not exist. Idempotent.
 * Runs on `npm run dev` and standalone as `npm run bootstrap`.
 *
 * Order matters: the DLQ before the orders queue (redrive policy needs its ARN),
 * the bus before the rule, the announcements queue before the rule target.
 */
import {
  CreateQueueCommand,
  GetQueueAttributesCommand,
  GetQueueUrlCommand,
  QueueDoesNotExist,
} from "@aws-sdk/client-sqs";
import {
  CreateTableCommand,
  DescribeTableCommand,
  ResourceNotFoundException,
} from "@aws-sdk/client-dynamodb";
import {
  CreateBucketCommand,
  HeadBucketCommand,
  PutBucketVersioningCommand,
} from "@aws-sdk/client-s3";
import {
  CreateEventBusCommand,
  DescribeEventBusCommand,
  PutRuleCommand,
  PutTargetsCommand,
} from "@aws-sdk/client-eventbridge";
import { PutMetricAlarmCommand } from "@aws-sdk/client-cloudwatch";
import type { AwsClients } from "./emulator.js";

export const NAMES = {
  ordersQueue: "chaos-pub-orders.fifo",
  walkoutsQueue: "chaos-pub-walkouts.fifo",
  announcementsQueue: "chaos-pub-announcements",
  tabsTable: "chaos-pub-tabs",
  receiptsBucket: "chaos-pub-receipts",
  bus: "chaos-pub",
  happyHourRule: "chaos-pub-happy-hour",
  metricsNamespace: "ChaosPub",
  walkoutsAlarm: "chaos-pub-too-many-walkouts",
} as const;

export const VISIBILITY_TIMEOUT_SECONDS = 8;
export const MAX_RECEIVE_COUNT = 3;

export interface Resource {
  readonly kind: string;
  readonly name: string;
  readonly arn: string;
  readonly created: boolean;
}

export interface Resources {
  readonly ordersQueueUrl: string;
  readonly walkoutsQueueUrl: string;
  readonly announcementsQueueUrl: string;
  readonly list: readonly Resource[];
}

type Log = (line: string) => void;

async function queueArn(sqs: AwsClients["sqs"], url: string): Promise<string> {
  const r = await sqs.send(new GetQueueAttributesCommand({ QueueUrl: url, AttributeNames: ["QueueArn"] }));
  const arn = r.Attributes?.QueueArn;
  if (!arn) throw new Error(`no QueueArn for ${url}`);
  return arn;
}

async function ensureQueue(
  sqs: AwsClients["sqs"],
  name: string,
  attributes: Record<string, string>,
): Promise<{ url: string; arn: string; created: boolean }> {
  try {
    const existing = await sqs.send(new GetQueueUrlCommand({ QueueName: name }));
    if (existing.QueueUrl) return { url: existing.QueueUrl, arn: await queueArn(sqs, existing.QueueUrl), created: false };
  } catch (e) {
    if (!(e instanceof QueueDoesNotExist)) throw e;
  }
  const r = await sqs.send(new CreateQueueCommand({ QueueName: name, Attributes: attributes }));
  if (!r.QueueUrl) throw new Error(`CreateQueue ${name} returned no URL`);
  return { url: r.QueueUrl, arn: await queueArn(sqs, r.QueueUrl), created: true };
}

async function ensureTable(dynamo: AwsClients["dynamo"], name: string): Promise<{ arn: string; created: boolean }> {
  let created = false;
  try {
    await dynamo.send(new DescribeTableCommand({ TableName: name }));
  } catch (e) {
    if (!(e instanceof ResourceNotFoundException)) throw e;
    await dynamo.send(
      new CreateTableCommand({
        TableName: name,
        BillingMode: "PAY_PER_REQUEST",
        AttributeDefinitions: [{ AttributeName: "patronId", AttributeType: "S" }],
        KeySchema: [{ AttributeName: "patronId", KeyType: "HASH" }],
      }),
    );
    created = true;
  }
  // Like DynamoDB itself, the emulator creates tables asynchronously.
  const deadline = Date.now() + 15_000;
  for (;;) {
    const d = await dynamo.send(new DescribeTableCommand({ TableName: name }));
    if (d.Table?.TableStatus === "ACTIVE") return { arn: d.Table.TableArn ?? "", created };
    if (Date.now() > deadline) throw new Error(`${name} not ACTIVE after 15s (status ${d.Table?.TableStatus ?? "?"})`);
    await new Promise((r) => setTimeout(r, 200));
  }
}

async function ensureBucket(s3: AwsClients["s3"], name: string): Promise<{ arn: string; created: boolean }> {
  let created = false;
  try {
    await s3.send(new HeadBucketCommand({ Bucket: name }));
  } catch {
    await s3.send(new CreateBucketCommand({ Bucket: name }));
    created = true;
  }
  await s3.send(new PutBucketVersioningCommand({ Bucket: name, VersioningConfiguration: { Status: "Enabled" } }));
  return { arn: `arn:aws:s3:::${name}`, created };
}

async function ensureBus(events: AwsClients["events"], name: string): Promise<{ arn: string; created: boolean }> {
  try {
    const r = await events.send(new DescribeEventBusCommand({ Name: name }));
    return { arn: r.Arn ?? "", created: false };
  } catch {
    const r = await events.send(new CreateEventBusCommand({ Name: name }));
    return { arn: r.EventBusArn ?? "", created: true };
  }
}

export async function bootstrap(aws: AwsClients, log: Log = () => {}): Promise<Resources> {
  const list: Resource[] = [];
  const add = (kind: string, name: string, arn: string, created: boolean): void => {
    list.push({ kind, name, arn, created });
    log(`${created ? "created" : "exists "} ${kind.padEnd(16)} ${name.padEnd(30)} ${arn}`);
  };

  const walkouts = await ensureQueue(aws.sqs, NAMES.walkoutsQueue, { FifoQueue: "true" });
  add("sqs.fifo", NAMES.walkoutsQueue, walkouts.arn, walkouts.created);

  const orders = await ensureQueue(aws.sqs, NAMES.ordersQueue, {
    FifoQueue: "true",
    ContentBasedDeduplication: "true",
    VisibilityTimeout: String(VISIBILITY_TIMEOUT_SECONDS),
    ReceiveMessageWaitTimeSeconds: "5",
    RedrivePolicy: JSON.stringify({ deadLetterTargetArn: walkouts.arn, maxReceiveCount: MAX_RECEIVE_COUNT }),
  });
  add("sqs.fifo", NAMES.ordersQueue, orders.arn, orders.created);

  const announcements = await ensureQueue(aws.sqs, NAMES.announcementsQueue, {});
  add("sqs", NAMES.announcementsQueue, announcements.arn, announcements.created);

  const table = await ensureTable(aws.dynamo, NAMES.tabsTable);
  add("dynamodb", NAMES.tabsTable, table.arn, table.created);

  const bucket = await ensureBucket(aws.s3, NAMES.receiptsBucket);
  add("s3", NAMES.receiptsBucket, bucket.arn, bucket.created);

  const bus = await ensureBus(aws.events, NAMES.bus);
  add("events.bus", NAMES.bus, bus.arn, bus.created);

  const rule = await aws.events.send(
    new PutRuleCommand({
      Name: NAMES.happyHourRule,
      EventBusName: NAMES.bus,
      State: "ENABLED",
      EventPattern: JSON.stringify({ source: ["chaos-pub"], "detail-type": ["HappyHour"] }),
    }),
  );
  // D6: try the input transformer onto the FIFO queue first; the announcements
  // queue is the fallback target the back office fans out from. Both are wired
  // here; milestone 4 decides which one delivers on this build.
  await aws.events.send(
    new PutTargetsCommand({
      Rule: NAMES.happyHourRule,
      EventBusName: NAMES.bus,
      Targets: [
        {
          Id: "orders-fifo",
          Arn: orders.arn,
          SqsParameters: { MessageGroupId: "happy-hour" },
          InputTransformer: {
            InputPathsMap: { patronId: "$.detail.patronId", drink: "$.detail.drink" },
            InputTemplate: '{"kind":"happyHour","patronId":<patronId>,"drink":<drink>}',
          },
        },
        { Id: "announcements", Arn: announcements.arn },
      ],
    }),
  );
  add("events.rule", NAMES.happyHourRule, rule.RuleArn ?? "", true);

  await aws.cloudwatch.send(
    new PutMetricAlarmCommand({
      AlarmName: NAMES.walkoutsAlarm,
      Namespace: NAMES.metricsNamespace,
      MetricName: "Walkouts",
      Statistic: "Sum",
      Period: 60,
      EvaluationPeriods: 1,
      Threshold: 3,
      ComparisonOperator: "GreaterThanThreshold",
      TreatMissingData: "notBreaching",
    }),
  );
  add("cloudwatch.alarm", NAMES.walkoutsAlarm, `arn:aws:cloudwatch:${aws.config.region}:000000000000:alarm:${NAMES.walkoutsAlarm}`, true);

  return { ordersQueueUrl: orders.url, walkoutsQueueUrl: walkouts.url, announcementsQueueUrl: announcements.url, list };
}
