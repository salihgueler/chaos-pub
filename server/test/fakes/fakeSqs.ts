/**
 * A hand-written stand-in for SQS. It keeps messages in an array and hands them out
 * the way we think SQS does. Every line here is our guess about SQS.
 */
import {
  DeleteMessageCommand,
  ReceiveMessageCommand,
  SendMessageCommand,
  type ChangeMessageVisibilityCommand,
  type ChangeMessageVisibilityCommandOutput,
  type DeleteMessageCommandOutput,
  type GetQueueAttributesCommand,
  type GetQueueAttributesCommandOutput,
  type PurgeQueueCommand,
  type PurgeQueueCommandOutput,
  type ReceiveMessageCommandOutput,
  type SendMessageCommandOutput,
} from "@aws-sdk/client-sqs";
import type { SqsPort } from "../../src/pubAws.js";

interface FakeMessage {
  readonly id: string;
  readonly body: string;
  visibleAt: number;
  receiveCount: number;
}

type AnySqsCommand =
  | SendMessageCommand
  | ReceiveMessageCommand
  | DeleteMessageCommand
  | ChangeMessageVisibilityCommand
  | GetQueueAttributesCommand
  | PurgeQueueCommand;

type AnySqsOutput =
  | SendMessageCommandOutput
  | ReceiveMessageCommandOutput
  | DeleteMessageCommandOutput
  | ChangeMessageVisibilityCommandOutput
  | GetQueueAttributesCommandOutput
  | PurgeQueueCommandOutput;

export class FakeSqs implements SqsPort {
  private readonly messages: FakeMessage[] = [];
  private nextId = 1;

  /** How long a received message stays hidden. 0 means it comes back right away. */
  constructor(private readonly visibilityTimeoutMs = 0) {}

  send(command: SendMessageCommand): Promise<SendMessageCommandOutput>;
  send(command: ReceiveMessageCommand): Promise<ReceiveMessageCommandOutput>;
  send(command: DeleteMessageCommand): Promise<DeleteMessageCommandOutput>;
  send(command: ChangeMessageVisibilityCommand): Promise<ChangeMessageVisibilityCommandOutput>;
  send(command: GetQueueAttributesCommand): Promise<GetQueueAttributesCommandOutput>;
  send(command: PurgeQueueCommand): Promise<PurgeQueueCommandOutput>;
  async send(command: AnySqsCommand): Promise<AnySqsOutput> {
    if (command instanceof SendMessageCommand) {
      const id = `msg-${this.nextId++}`;
      this.messages.push({ id, body: command.input.MessageBody ?? "", visibleAt: 0, receiveCount: 0 });
      return { MessageId: id, $metadata: {} };
    }

    if (command instanceof ReceiveMessageCommand) {
      const now = Date.now();
      const max = command.input.MaxNumberOfMessages ?? 1;
      const visible = this.messages.filter((m) => m.visibleAt <= now).slice(0, max);
      for (const m of visible) {
        m.visibleAt = now + this.visibilityTimeoutMs;
        m.receiveCount += 1;
      }
      return {
        Messages: visible.map((m) => ({
          MessageId: m.id,
          Body: m.body,
          // Our guess: a message keeps its receipt handle.
          ReceiptHandle: `rh-${m.id}`,
          Attributes: { ApproximateReceiveCount: String(m.receiveCount) },
        })),
        $metadata: {},
      };
    }

    if (command instanceof DeleteMessageCommand) {
      const i = this.messages.findIndex((m) => `rh-${m.id}` === command.input.ReceiptHandle);
      if (i >= 0) this.messages.splice(i, 1);
      return { $metadata: {} };
    }

    throw new Error(`FakeSqs does not handle ${command.constructor.name}`);
  }
}
