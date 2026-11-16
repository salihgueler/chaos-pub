/**
 * Errors that are hard to cause on purpose against AWS. These tests stay on the
 * hand-written fakes: they check how the pub reacts, and the fake only sets the scene.
 */
import { describe, expect, it } from "vitest";
import { S3Client } from "@aws-sdk/client-s3";
import { EventBridgeClient } from "@aws-sdk/client-eventbridge";
import { CloudWatchClient } from "@aws-sdk/client-cloudwatch";
import { PubAws } from "../src/pubAws.js";
import { FakeSqs } from "./fakes/fakeSqs.js";
import { FakeDynamo } from "./fakes/fakeDynamo.js";

function pubWith(sqs: FakeSqs): PubAws {
  const region = "us-east-1";
  const clients = {
    sqs,
    dynamo: new FakeDynamo(),
    s3: new S3Client({ region }),
    events: new EventBridgeClient({ region }),
    cloudwatch: new CloudWatchClient({ region }),
  };
  return new PubAws(clients, "fake://orders.fifo", "fake://announcements", "fake://walkouts.fifo", "chaos-pub-tabs");
}

describe("serving when SQS refuses", () => {
  it("keeps working when the receipt handle has expired before the delete", async () => {
    const sqs = new FakeSqs();
    const pub = pubWith(sqs);
    await pub.sendOrder({ patronId: "bea", drink: "beer", orderNo: 1, night: 1 });
    const order = await pub.takeOrder(0);
    expect(order).not.toBeNull();

    sqs.failNextDeleteAsExpired();

    // The order will come back, and the tab's charge rule stops a second charge.
    // So a late delete is not a failed serve: the pub reports it and carries on.
    await expect(pub.completeOrder(order?.receiptHandle ?? "")).resolves.toBe(false);
  });
});
