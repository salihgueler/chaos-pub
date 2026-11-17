/**
 * Every AWS call the game makes, one function each, named after the PRD step.
 * No game logic here; `game.ts` decides when to call what. Each function states
 * which emulator behaviour it relies on, so the fidelity report can point at it.
 */
import {
  ChangeMessageVisibilityCommand,
  DeleteMessageCommand,
  GetQueueAttributesCommand,
  PurgeQueueCommand,
  ReceiveMessageCommand,
  SendMessageCommand,
  type ChangeMessageVisibilityCommandOutput,
  type DeleteMessageCommandOutput,
  type GetQueueAttributesCommandOutput,
  type PurgeQueueCommandOutput,
  type ReceiveMessageCommandOutput,
  type SendMessageCommandOutput,
} from "@aws-sdk/client-sqs";
import {
  ConditionalCheckFailedException,
  GetItemCommand,
  PutItemCommand,
  UpdateItemCommand,
  type GetItemCommandOutput,
  type PutItemCommandOutput,
  type UpdateItemCommandOutput,
} from "@aws-sdk/client-dynamodb";
import {
  GetObjectCommand,
  HeadObjectCommand,
  ListObjectVersionsCommand,
  ListObjectsV2Command,
  PutObjectCommand,
  type S3Client,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import {
  PutEventsCommand,
  type EventBridgeClient,
} from "@aws-sdk/client-eventbridge";
import {
  DescribeAlarmsCommand,
  GetMetricStatisticsCommand,
  PutMetricDataCommand,
  type CloudWatchClient,
} from "@aws-sdk/client-cloudwatch";
import {
  PRICES,
  type AlarmState,
  type Drink,
  type ReceiptFrame,
} from "@chaos-pub/shared";
import { NAMES } from "./bootstrap.js";

/**
 * The SQS calls the pub makes. A real SQSClient fits this, and so does a
 * hand-written fake in the tests.
 */
export interface SqsPort {
  send(command: SendMessageCommand): Promise<SendMessageCommandOutput>;
  send(command: ReceiveMessageCommand): Promise<ReceiveMessageCommandOutput>;
  send(command: DeleteMessageCommand): Promise<DeleteMessageCommandOutput>;
  send(
    command: ChangeMessageVisibilityCommand,
  ): Promise<ChangeMessageVisibilityCommandOutput>;
  send(
    command: GetQueueAttributesCommand,
  ): Promise<GetQueueAttributesCommandOutput>;
  send(command: PurgeQueueCommand): Promise<PurgeQueueCommandOutput>;
}

/** The DynamoDB calls the pub makes. A real DynamoDBClient fits this too. */
export interface DynamoPort {
  send(command: PutItemCommand): Promise<PutItemCommandOutput>;
  send(command: GetItemCommand): Promise<GetItemCommandOutput>;
  send(command: UpdateItemCommand): Promise<UpdateItemCommandOutput>;
}

export interface PubClients {
  readonly sqs: SqsPort;
  readonly dynamo: DynamoPort;
  readonly s3: S3Client;
  readonly events: EventBridgeClient;
  readonly cloudwatch: CloudWatchClient;
}

/**
 * Which id the tab is charged against, so a drink is charged once per order.
 * Each order comes with a receipt handle from SQS, and we use it as the order's id.
 */
export function chargeKey(order: ReceivedOrder): string {
  return order.messageId;
}

export interface OrderBody {
  readonly patronId: string;
  readonly drink: Drink;
  readonly orderNo: number;
  /**
   * Which night this order belongs to. The queue has ContentBasedDeduplication on,
   * so without this a restarted night with the same seed resends identical bodies
   * within the 5-minute window and SQS drops them (fidelity 4 works on 1.0.54, and
   * on AWS). Same night, same patron, same order text still dedups, as intended.
   */
  readonly night: number;
}

export interface ReceivedOrder extends OrderBody {
  readonly messageId: string;
  readonly receiptHandle: string;
  readonly receiveCount: number;
}

/** A message on the walkouts queue: the order body, however it got there. */
export interface WalkoutRecord extends OrderBody {
  readonly messageId: string;
  readonly receiptHandle: string;
}

export type TabStatus = "OPEN" | "SETTLED" | "WALKED_OUT";

export interface Tab {
  readonly patronId: string;
  readonly name: string;
  readonly seat: number;
  readonly status: TabStatus;
  readonly owed: number;
  readonly drinks: number;
  readonly charged: readonly string[];
}

/**
 * A DeleteMessage or ChangeMessageVisibility that arrived after the message's visibility
 * timeout. SQS names this `ReceiptHandleIsInvalid` ("The receipt handle has expired");
 * 1.0.322 words it as an invalid `ReceiptHandle` parameter with reason "The receipt
 * handle has expired". Match either so the game does not depend on the error code.
 */
export function isExpiredReceiptHandle(e: unknown): boolean {
  if (!(e instanceof Error)) return false;
  return (
    e.name === "ReceiptHandleIsInvalid" ||
    /receipt handle has expired/i.test(e.message)
  );
}

export class PubAws {
  constructor(
    private readonly aws: PubClients,
    private readonly ordersQueueUrl: string,
    private readonly announcementsQueueUrl: string,
    private readonly walkoutsQueueUrl: string,
    private readonly tabsTable: string = NAMES.tabsTable,
  ) {}

  // SQS ---------------------------------------------------------------------

  /** PRD 6.2: a patron orders. Behaviour 1 (FIFO within a group), 4 (content-based dedup). */
  async sendOrder(order: OrderBody): Promise<string> {
    const r = await this.aws.sqs.send(
      new SendMessageCommand({
        QueueUrl: this.ordersQueueUrl,
        MessageGroupId: order.patronId,
        MessageBody: JSON.stringify(order),
      }),
    );
    return r.MessageId ?? "";
  }

  /** One message, long poll. Behaviour 3 (visibility timeout starts now). Used by the tests. */
  async takeOrder(waitSeconds = 1): Promise<ReceivedOrder | null> {
    return (await this.takeOrders(1, waitSeconds))[0] ?? null;
  }

  /**
   * PRD 6.4: the orders the bar can see. One ReceiveMessage for up to `max` messages;
   * FIFO hands back at most one per message group whose earlier message is not in
   * flight, so with five patrons this is at most five tickets, each with its own
   * visibility timeout running from now.
   */
  async takeOrders(
    max = 10,
    waitSeconds = 0,
  ): Promise<readonly ReceivedOrder[]> {
    const r = await this.aws.sqs.send(
      new ReceiveMessageCommand({
        QueueUrl: this.ordersQueueUrl,
        MaxNumberOfMessages: max,
        WaitTimeSeconds: waitSeconds,
        MessageSystemAttributeNames: ["ApproximateReceiveCount"],
      }),
    );
    const out: ReceivedOrder[] = [];
    for (const m of r.Messages ?? []) {
      if (!m.Body || !m.ReceiptHandle) continue;
      const body = JSON.parse(m.Body) as OrderBody;
      out.push({
        ...body,
        messageId: m.MessageId ?? "",
        receiptHandle: m.ReceiptHandle,
        receiveCount: Number.parseInt(
          m.Attributes?.ApproximateReceiveCount ?? "1",
          10,
        ),
      });
    }
    return out;
  }

  /**
   * PRD 6.4 Serve, last step. Returns false when the receipt handle had already expired:
   * the order's visibility timeout ran out before the delete, so SQS has put it back on
   * the queue and it will be redelivered (the tab's idempotency condition stops a second
   * charge). 1.0.322 rejects a late DeleteMessage this way; the game must not treat it
   * as a failed tick.
   */
  async completeOrder(receiptHandle: string): Promise<boolean> {
    try {
      await this.aws.sqs.send(
        new DeleteMessageCommand({
          QueueUrl: this.ordersQueueUrl,
          ReceiptHandle: receiptHandle,
        }),
      );
      return true;
    } catch (e) {
      if (isExpiredReceiptHandle(e)) return false;
      throw e;
    }
  }

  /**
   * Give a ticket back early with ChangeMessageVisibility 0. NotImplemented on 1.0.54
   * (a refused drink waited out the full timeout); works on 1.0.265. Returns whether
   * the build did it, so the game can report the observation.
   */
  async returnOrder(receiptHandle: string): Promise<boolean> {
    try {
      await this.aws.sqs.send(
        new ChangeMessageVisibilityCommand({
          QueueUrl: this.ordersQueueUrl,
          ReceiptHandle: receiptHandle,
          VisibilityTimeout: 0,
        }),
      );
      return true;
    } catch (e) {
      if (e instanceof Error && e.name === "NotImplemented") return false;
      throw e;
    }
  }

  /**
   * PRD 6.6, the real path on 1.0.54: read the HappyHour envelopes the rule
   * delivered to the announcements queue and fan each out to the FIFO queue in the
   * patron's own group. Returns how many were fanned out.
   */
  async fanOutAnnouncements(
    drinkFor: (patronId: string) => Drink = () => "beer",
    night: number = Date.now() % 1_000_000,
  ): Promise<number> {
    const r = await this.aws.sqs.send(
      new ReceiveMessageCommand({
        QueueUrl: this.announcementsQueueUrl,
        MaxNumberOfMessages: 10,
        WaitTimeSeconds: 0,
      }),
    );
    let n = 0;
    for (const m of r.Messages ?? []) {
      if (!m.Body || !m.ReceiptHandle) continue;
      const envelope = JSON.parse(m.Body) as {
        "detail-type"?: string;
        detail?: { patronId?: string };
      };
      const patronId = envelope.detail?.patronId;
      if (envelope["detail-type"] === "HappyHour" && patronId) {
        // The game's own night nonce: its intake drops orders stamped with another night.
        await this.sendOrder({
          patronId,
          drink: drinkFor(patronId),
          orderNo: 0,
          night,
        });
        n += 1;
      }
      await this.aws.sqs.send(
        new DeleteMessageCommand({
          QueueUrl: this.announcementsQueueUrl,
          ReceiptHandle: m.ReceiptHandle,
        }),
      );
    }
    return n;
  }

  /**
   * The redrive policy is stored but not applied on 1.0.54 (fidelity 5), so the game
   * moves an order to the walkouts queue itself once it has been received
   * maxReceiveCount+1 times. Same end state as a real DLQ, done by hand. Returns the
   * walkouts message id so the game can tell its own entries from redriven ones.
   */
  async walkOut(order: ReceivedOrder): Promise<string> {
    const r = await this.aws.sqs.send(
      new SendMessageCommand({
        QueueUrl: this.walkoutsQueueUrl,
        MessageGroupId: order.patronId,
        MessageDeduplicationId: `${order.messageId}-${order.receiveCount}`,
        MessageBody: JSON.stringify({
          patronId: order.patronId,
          drink: order.drink,
          orderNo: order.orderNo,
          night: order.night,
          receiveCount: order.receiveCount,
        }),
      }),
    );
    await this.completeOrder(order.receiptHandle);
    return r.MessageId ?? "";
  }

  /**
   * Read the walkouts queue without consuming it. On a build that applies the redrive
   * policy, SQS moves an order here on its own at receive maxReceiveCount+1 and the
   * game never sees that receive, so this is how it finds out. `VisibilityTimeout: 0`
   * asks for the messages to stay visible; the queue remains the record of the night's
   * walkouts and `walkoutsDepth` counts in-flight messages too in case a build ignores
   * the per-receive timeout.
   */
  async peekWalkouts(): Promise<readonly WalkoutRecord[]> {
    const r = await this.aws.sqs.send(
      new ReceiveMessageCommand({
        QueueUrl: this.walkoutsQueueUrl,
        MaxNumberOfMessages: 10,
        WaitTimeSeconds: 0,
        VisibilityTimeout: 0,
      }),
    );
    const out: WalkoutRecord[] = [];
    for (const m of r.Messages ?? []) {
      if (!m.Body || !m.ReceiptHandle) continue;
      try {
        const body = JSON.parse(m.Body) as OrderBody;
        out.push({
          ...body,
          messageId: m.MessageId ?? "",
          receiptHandle: m.ReceiptHandle,
        });
      } catch {
        // not an order body; leave it for whoever put it there
      }
    }
    return out;
  }

  /** Remove one walkouts message (an entry from a night that is over). */
  async forgetWalkout(receiptHandle: string): Promise<void> {
    await this.aws.sqs.send(
      new DeleteMessageCommand({
        QueueUrl: this.walkoutsQueueUrl,
        ReceiptHandle: receiptHandle,
      }),
    );
  }

  /** Fresh start: empty the walkouts queue by receive-and-delete (no PurgeQueue on 1.0.54). */
  async drainWalkouts(): Promise<number> {
    let n = 0;
    for (;;) {
      const r = await this.aws.sqs.send(
        new ReceiveMessageCommand({
          QueueUrl: this.walkoutsQueueUrl,
          MaxNumberOfMessages: 10,
          WaitTimeSeconds: 0,
        }),
      );
      const messages = r.Messages ?? [];
      if (messages.length === 0) return n;
      for (const m of messages) {
        if (m.ReceiptHandle) await this.forgetWalkout(m.ReceiptHandle);
        n += 1;
      }
    }
  }

  /** Everything on the walkouts queue, visible or in flight (a peek must not change the count). */
  async walkoutsDepth(): Promise<number> {
    const d = await this.queueDepth(this.walkoutsQueueUrl);
    return d.visible + d.inFlight;
  }

  /**
   * PRD 6.9 closing time and a fresh start: empty the orders queue. PurgeQueue first
   * (works on 1.0.265, NotImplemented on 1.0.54); otherwise receive-and-delete until
   * the queue answers empty. Reports how many went and which way.
   */
  async clearOrders(): Promise<{
    count: number;
    by: "purge" | "receive-and-delete";
    purgeSupported: boolean;
  }> {
    const before = await this.queueDepth();
    try {
      await this.aws.sqs.send(
        new PurgeQueueCommand({ QueueUrl: this.ordersQueueUrl }),
      );
      return {
        count: before.visible + before.inFlight,
        by: "purge",
        purgeSupported: true,
      };
    } catch (e) {
      if (!(e instanceof Error)) throw e;
      // AWS allows one PurgeQueue per queue per 60 seconds, and 1.0.265 enforces the same
      // (PurgeQueueInProgress): a startup purge followed by a short night hits it. The
      // build supports purge; this call just drains by hand.
      if (e.name === "PurgeQueueInProgress")
        return {
          count: await this.drainOrders(),
          by: "receive-and-delete",
          purgeSupported: true,
        };
      if (e.name !== "NotImplemented") throw e;
    }
    return {
      count: await this.drainOrders(),
      by: "receive-and-delete",
      purgeSupported: false,
    };
  }

  /**
   * Receive-and-delete until the queue answers empty. Visible messages only; an
   * in-flight one reappears after its timeout.
   */
  async drainOrders(): Promise<number> {
    let n = 0;
    for (;;) {
      const r = await this.aws.sqs.send(
        new ReceiveMessageCommand({
          QueueUrl: this.ordersQueueUrl,
          MaxNumberOfMessages: 10,
          WaitTimeSeconds: 0,
        }),
      );
      const messages = r.Messages ?? [];
      if (messages.length === 0) return n;
      for (const m of messages) {
        if (m.ReceiptHandle) await this.completeOrder(m.ReceiptHandle);
        n += 1;
      }
    }
  }

  async queueDepth(
    queueUrl = this.ordersQueueUrl,
  ): Promise<{ visible: number; inFlight: number }> {
    const r = await this.aws.sqs.send(
      new GetQueueAttributesCommand({
        QueueUrl: queueUrl,
        AttributeNames: [
          "ApproximateNumberOfMessages",
          "ApproximateNumberOfMessagesNotVisible",
        ],
      }),
    );
    return {
      visible: Number.parseInt(
        r.Attributes?.ApproximateNumberOfMessages ?? "0",
        10,
      ),
      inFlight: Number.parseInt(
        r.Attributes?.ApproximateNumberOfMessagesNotVisible ?? "0",
        10,
      ),
    };
  }

  // DynamoDB ----------------------------------------------------------------

  /** PRD 6.2: on arrival, the tab item. */
  async openTab(patronId: string, name: string, seat: number): Promise<void> {
    await this.aws.dynamo.send(
      new PutItemCommand({
        TableName: this.tabsTable,
        Item: {
          patronId: { S: patronId },
          name: { S: name },
          seat: { N: String(seat) },
          status: { S: "OPEN" },
          owed: { N: "0" },
          drinks: { N: "0" },
        },
      }),
    );
  }

  async readTab(patronId: string): Promise<Tab | null> {
    const r = await this.aws.dynamo.send(
      new GetItemCommand({
        TableName: this.tabsTable,
        Key: { patronId: { S: patronId } },
        ConsistentRead: true,
      }),
    );
    const i = r.Item;
    if (!i) return null;
    return {
      patronId,
      name: i.name?.S ?? "",
      seat: Number.parseInt(i.seat?.N ?? "0", 10),
      status: (i.status?.S as TabStatus | undefined) ?? "OPEN",
      owed: Number.parseFloat(i.owed?.N ?? "0"),
      drinks: Number.parseInt(i.drinks?.N ?? "0", 10),
      charged: i.charged?.SS ?? [],
    };
  }

  /**
   * PRD 6.4 Serve: charge the tab once per ORDER. Behaviour 6: a second attempt for
   * the same order fails on the condition and changes nothing. `orderId` comes from
   * `chargeKey`. Charged ids live in a string set so an old order returning late is
   * caught too. Returns false when the condition failed (the "tab protected" moment).
   */
  async chargeTab(
    patronId: string,
    drink: Drink,
    orderId: string,
    price = PRICES[drink],
  ): Promise<boolean> {
    try {
      await this.aws.dynamo.send(
        new UpdateItemCommand({
          TableName: this.tabsTable,
          Key: { patronId: { S: patronId } },
          UpdateExpression: "ADD owed :price, drinks :one, charged :ids",
          ConditionExpression:
            "(attribute_not_exists(charged) OR NOT contains(charged, :id)) AND #st = :open",
          ExpressionAttributeNames: { "#st": "status" },
          ExpressionAttributeValues: {
            ":price": { N: price.toFixed(2) },
            ":one": { N: "1" },
            ":ids": { SS: [orderId] },
            ":id": { S: orderId },
            ":open": { S: "OPEN" },
          },
        }),
      );
      return true;
    } catch (e) {
      if (e instanceof ConditionalCheckFailedException) return false;
      throw e;
    }
  }

  /**
   * PRD 6.2 Settle: OPEN to SETTLED, conditional. Behaviour 6 again: the second
   * click fails and the bartender shrugs. Returns the amount, or null if not OPEN.
   */
  async settleTab(patronId: string): Promise<number | null> {
    try {
      const r = await this.aws.dynamo.send(
        new UpdateItemCommand({
          TableName: this.tabsTable,
          Key: { patronId: { S: patronId } },
          UpdateExpression: "SET #st = :settled",
          ConditionExpression: "#st = :open",
          ExpressionAttributeNames: { "#st": "status" },
          ExpressionAttributeValues: {
            ":settled": { S: "SETTLED" },
            ":open": { S: "OPEN" },
          },
          ReturnValues: "ALL_NEW",
        }),
      );
      return Number.parseFloat(r.Attributes?.owed?.N ?? "0");
    } catch (e) {
      if (e instanceof ConditionalCheckFailedException) return null;
      throw e;
    }
  }

  async markWalkout(patronId: string): Promise<void> {
    await this.aws.dynamo
      .send(
        new UpdateItemCommand({
          TableName: this.tabsTable,
          Key: { patronId: { S: patronId } },
          UpdateExpression: "SET #st = :w",
          ConditionExpression: "#st = :open",
          ExpressionAttributeNames: { "#st": "status" },
          ExpressionAttributeValues: {
            ":w": { S: "WALKED_OUT" },
            ":open": { S: "OPEN" },
          },
        }),
      )
      .catch((e: unknown) => {
        if (!(e instanceof ConditionalCheckFailedException)) throw e;
      });
  }

  // S3 ----------------------------------------------------------------------

  /** PRD 6.7: one receipt per served drink. Behaviour 8: versioning keeps earlier writes. */
  async writeReceipt(
    patronId: string,
    orderNo: number,
    drink: Drink,
    price: number,
    bartenderBac: number,
    note = "",
  ): Promise<string> {
    const key = `receipts/${patronId}/${String(orderNo).padStart(3, "0")}.txt`;
    const servedAt = new Date().toISOString();
    await this.aws.s3.send(
      new PutObjectCommand({
        Bucket: NAMES.receiptsBucket,
        Key: key,
        Body: `${patronId}\n${drink}\n£${price.toFixed(2)}\n${servedAt}\nbartender BAC ${bartenderBac}${note ? `\n${note}` : ""}\n`,
        ContentType: "text/plain",
        Metadata: {
          drink,
          price: price.toFixed(2),
          servedat: servedAt,
          bartenderbac: String(bartenderBac),
        },
      }),
    );
    return key;
  }

  async listReceipts(
    limit = 8,
  ): Promise<readonly { key: string; lastModified: Date }[]> {
    const r = await this.aws.s3.send(
      new ListObjectsV2Command({
        Bucket: NAMES.receiptsBucket,
        Prefix: "receipts/",
      }),
    );
    return (r.Contents ?? [])
      .flatMap((o) =>
        o.Key && o.LastModified
          ? [{ key: o.Key, lastModified: o.LastModified }]
          : [],
      )
      .sort((a, b) => b.lastModified.getTime() - a.lastModified.getTime())
      .slice(0, limit);
  }

  /** PRD 6.7: the newest receipts with their metadata and whether a correction exists. */
  async wallFrames(
    limit = 8,
    nameOf: (patronId: string) => string = (id) => id,
  ): Promise<readonly ReceiptFrame[]> {
    const newest = await this.listReceipts(limit);
    const frames: ReceiptFrame[] = [];
    for (const { key, lastModified } of newest) {
      const [head, versions] = await Promise.all([
        this.aws.s3.send(
          new HeadObjectCommand({ Bucket: NAMES.receiptsBucket, Key: key }),
        ),
        this.aws.s3.send(
          new ListObjectVersionsCommand({
            Bucket: NAMES.receiptsBucket,
            Prefix: key,
          }),
        ),
      ]);
      const meta = head.Metadata ?? {};
      const patronId = key.split("/")[1] ?? "";
      frames.push({
        key,
        patronId,
        patronName: nameOf(patronId),
        drink: (meta.drink as Drink | undefined) ?? "beer",
        price: Number.parseFloat(meta.price ?? "0"),
        bartenderBac: Number.parseInt(meta.bartenderbac ?? "0", 10),
        servedAt: meta.servedat ?? lastModified.toISOString(),
        corrected: (versions.Versions ?? []).length > 1,
        // The browser fetches this same-origin path; Vite proxies /receipts/* to the presigned URL
        // the back office serves at /receipt?key=. The emulator sends no CORS headers (finding), so
        // a direct cross-origin presigned fetch from the page would be blocked.
        href: `/receipt?key=${encodeURIComponent(key)}`,
      });
    }
    return frames;
  }

  async countReceipts(): Promise<number> {
    const r = await this.aws.s3.send(
      new ListObjectsV2Command({
        Bucket: NAMES.receiptsBucket,
        Prefix: "receipts/",
      }),
    );
    return r.KeyCount ?? r.Contents?.length ?? 0;
  }

  /**
   * Behaviour 8 in practice: presign the GET (proving the URL resolves) and fetch the bytes
   * through the trusted agent, so the browser can get them same-origin. The presigned URL
   * is returned too and sent as a header, so a curious player can see it was real.
   */
  async fetchReceipt(
    key: string,
  ): Promise<{ body: Buffer; contentType: string; presignedUrl: string }> {
    const presignedUrl = await this.presignReceipt(key);
    const r = await this.aws.s3.send(
      new GetObjectCommand({ Bucket: NAMES.receiptsBucket, Key: key }),
    );
    const bytes = await r.Body?.transformToByteArray();
    return {
      body: Buffer.from(bytes ?? new Uint8Array()),
      contentType: r.ContentType ?? "text/plain",
      presignedUrl,
    };
  }

  /** Behaviour 8: a presigned GET the emulator serves. */
  async presignReceipt(key: string): Promise<string> {
    return getSignedUrl(
      this.aws.s3,
      new GetObjectCommand({ Bucket: NAMES.receiptsBucket, Key: key }),
      { expiresIn: 300 },
    );
  }

  // EventBridge -------------------------------------------------------------

  /** PRD 6.6: one event per seated patron. Behaviour 7. */
  async announceHappyHour(
    patronIds: readonly string[],
    drink: Drink = "beer",
  ): Promise<number> {
    if (patronIds.length === 0) return 0;
    const r = await this.aws.events.send(
      new PutEventsCommand({
        Entries: patronIds.map((patronId) => ({
          EventBusName: NAMES.bus,
          Source: "chaos-pub",
          DetailType: "HappyHour",
          Detail: JSON.stringify({ patronId, drink }),
        })),
      }),
    );
    return r.FailedEntryCount ?? 0;
  }

  // CloudWatch --------------------------------------------------------------

  /** PRD 6.8: batched every 5 seconds by the game loop. Behaviour 9. */
  async putMetrics(values: Readonly<Record<string, number>>): Promise<void> {
    const data = Object.entries(values).map(([MetricName, Value]) => ({
      MetricName,
      Value,
      Unit: "Count" as const,
    }));
    if (data.length === 0) return;
    await this.aws.cloudwatch.send(
      new PutMetricDataCommand({
        Namespace: NAMES.metricsNamespace,
        MetricData: data,
      }),
    );
  }

  /** Behaviour 9: the inspector's mood is the alarm state, as CloudWatch evaluates it. */
  async alarmState(): Promise<{ state: AlarmState; reason: string }> {
    const r = await this.aws.cloudwatch.send(
      new DescribeAlarmsCommand({ AlarmNames: [NAMES.walkoutsAlarm] }),
    );
    const a = r.MetricAlarms?.[0];
    const state = a?.StateValue;
    return {
      state:
        state === "OK" || state === "ALARM" || state === "INSUFFICIENT_DATA"
          ? state
          : "UNKNOWN",
      reason: a?.StateReason ?? "",
    };
  }

  /** Behaviour 9: the scoreboard reads back what PutMetricData sent, summed over the last minute. */
  async lastMinuteSums(
    metricNames: readonly string[],
  ): Promise<Record<string, number>> {
    const end = new Date();
    const start = new Date(end.getTime() - 60_000);
    const out: Record<string, number> = {};
    await Promise.all(
      metricNames.map(async (name) => {
        const r = await this.aws.cloudwatch.send(
          new GetMetricStatisticsCommand({
            Namespace: NAMES.metricsNamespace,
            MetricName: name,
            StartTime: start,
            EndTime: end,
            Period: 60,
            Statistics: ["Sum"],
          }),
        );
        out[name] = (r.Datapoints ?? []).reduce(
          (sum, d) => sum + (d.Sum ?? 0),
          0,
        );
      }),
    );
    return out;
  }
}
