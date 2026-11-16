/**
 * Builds the PubAws the tests talk to: the real pub code, wired to the fakes.
 */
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
