/**
 * A hand-written stand-in for the DynamoDB tabs table. It stores items in a Map and
 * re-implements the one conditional update the pub uses to charge a tab.
 */
import {
  ConditionalCheckFailedException,
  GetItemCommand,
  PutItemCommand,
  UpdateItemCommand,
  type AttributeValue,
  type GetItemCommandOutput,
  type PutItemCommandOutput,
  type UpdateItemCommandOutput,
} from "@aws-sdk/client-dynamodb";
import type { DynamoPort } from "../../src/pubAws.js";

type Item = Record<string, AttributeValue>;

export class FakeDynamo implements DynamoPort {
  private readonly items = new Map<string, Item>();

  send(command: PutItemCommand): Promise<PutItemCommandOutput>;
  send(command: GetItemCommand): Promise<GetItemCommandOutput>;
  send(command: UpdateItemCommand): Promise<UpdateItemCommandOutput>;
  async send(command: PutItemCommand | GetItemCommand | UpdateItemCommand): Promise<PutItemCommandOutput | GetItemCommandOutput | UpdateItemCommandOutput> {
    if (command instanceof PutItemCommand) {
      const item = command.input.Item ?? {};
      this.items.set(item.patronId?.S ?? "", { ...item });
      return { $metadata: {} };
    }

    if (command instanceof GetItemCommand) {
      const item = this.items.get(command.input.Key?.patronId?.S ?? "");
      return { Item: item ? { ...item } : undefined, $metadata: {} };
    }

    if (command instanceof UpdateItemCommand && command.input.UpdateExpression?.startsWith("ADD owed")) {
      const item = this.items.get(command.input.Key?.patronId?.S ?? "");
      const values = command.input.ExpressionAttributeValues ?? {};
      const orderId = values[":id"]?.S ?? "";
      const charged = item?.charged?.SS ?? [];
      // The condition: charge each order id once, and only on an open tab.
      if (!item || charged.includes(orderId) || item.status?.S !== "OPEN") {
        throw new ConditionalCheckFailedException({ message: "The conditional request failed", $metadata: {} });
      }
      item.owed = { N: String(Number(item.owed?.N ?? "0") + Number(values[":price"]?.N ?? "0")) };
      item.drinks = { N: String(Number(item.drinks?.N ?? "0") + 1) };
      item.charged = { SS: [...charged, orderId] };
      return { $metadata: {} };
    }

    throw new Error(`FakeDynamo does not handle ${command.constructor.name}`);
  }
}
