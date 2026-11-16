/**
 * Builds the PubAws the tests talk to: the real pub code, wired to either the fakes
 * or real AWS clients.
 *
 *   TEST_TARGET unset   hand-written fakes, no network
 *   TEST_TARGET=aws     real SDK clients from the default credential chain. The test
 *                       creates its own queue and table and deletes them afterwards.
 */
import { randomUUID } from "node:crypto";
import { CreateQueueCommand, DeleteQueueCommand, SQSClient } from "@aws-sdk/client-sqs";
import { CreateTableCommand, DeleteTableCommand, DynamoDBClient, waitUntilTableExists } from "@aws-sdk/client-dynamodb";
import { S3Client } from "@aws-sdk/client-s3";
import { EventBridgeClient } from "@aws-sdk/client-eventbridge";
import { CloudWatchClient } from "@aws-sdk/client-cloudwatch";
import { PubAws } from "../../src/pubAws.js";
import { FakeSqs } from "../fakes/fakeSqs.js";
import { FakeDynamo } from "../fakes/fakeDynamo.js";

export interface TestPub {
  readonly pub: PubAws;
  cleanup(): Promise<void>;
}

export async function testPub(): Promise<TestPub> {
  return process.env.TEST_TARGET === "aws" ? awsPub() : fakePub();
}

async function fakePub(): Promise<TestPub> {
  const region = "us-east-1";
  const clients = {
    sqs: new FakeSqs(),
    dynamo: new FakeDynamo(),
    // The serve path does not touch these; the pub only needs them to exist.
    s3: new S3Client({ region }),
    events: new EventBridgeClient({ region }),
    cloudwatch: new CloudWatchClient({ region }),
  };
  const pub = new PubAws(clients, "fake://orders.fifo", "fake://announcements", "fake://walkouts.fifo", "chaos-pub-tabs");
  return { pub, cleanup: async () => {} };
}

async function awsPub(): Promise<TestPub> {
  // SQS returns queue URLs with the AWS host name. By default the SDK sends each call to
  // that host instead of the endpoint you configured, so a local endpoint would be skipped.
  // On AWS both are the same host, so this changes nothing there.
  const sqs = new SQSClient({ useQueueUrlAsEndpoint: false });
  const dynamo = new DynamoDBClient({});
  const run = randomUUID().slice(0, 8);
  const queueName = `chaos-pub-test-${run}.fifo`;
  const tableName = `chaos-pub-test-tabs-${run}`;

  const queue = await sqs.send(
    new CreateQueueCommand({
      QueueName: queueName,
      Attributes: { FifoQueue: "true", ContentBasedDeduplication: "true", VisibilityTimeout: "2" },
    }),
  );
  const queueUrl = queue.QueueUrl ?? "";
  await dynamo.send(
    new CreateTableCommand({
      TableName: tableName,
      AttributeDefinitions: [{ AttributeName: "patronId", AttributeType: "S" }],
      KeySchema: [{ AttributeName: "patronId", KeyType: "HASH" }],
      BillingMode: "PAY_PER_REQUEST",
    }),
  );
  await waitUntilTableExists({ client: dynamo, maxWaitTime: 120 }, { TableName: tableName });

  const clients = { sqs, dynamo, s3: new S3Client({}), events: new EventBridgeClient({}), cloudwatch: new CloudWatchClient({}) };
  const pub = new PubAws(clients, queueUrl, queueUrl, queueUrl, tableName);
  return {
    pub,
    cleanup: async () => {
      await sqs.send(new DeleteQueueCommand({ QueueUrl: queueUrl }));
      await dynamo.send(new DeleteTableCommand({ TableName: tableName }));
    },
  };
}
