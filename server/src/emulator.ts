/**
 * Connection to the local AWS Emulator.
 *
 * Reads the three files the emulator writes at start into ~/.aws/emulator/<port>/
 * (config, emulator_credentials, ca.pem), builds ONE https.Agent that trusts that
 * per-boot CA, and hands out SDK clients configured with it. TLS verification is
 * never disabled; the browser never sees any of this.
 */
import { readFileSync, existsSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { Agent } from "node:https";
import { execFileSync } from "node:child_process";
import { NodeHttpHandler } from "@smithy/node-http-handler";
import { fromIni } from "@aws-sdk/credential-providers";
import { SQSClient } from "@aws-sdk/client-sqs";
import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import { S3Client } from "@aws-sdk/client-s3";
import { EventBridgeClient } from "@aws-sdk/client-eventbridge";
import { CloudWatchClient } from "@aws-sdk/client-cloudwatch";

export interface EmulatorConfig {
  readonly port: number;
  readonly home: string;
  readonly endpoint: string;
  readonly region: string;
  readonly credentialsFile: string;
  readonly caFile: string;
}

export class EmulatorNotRunningError extends Error {
  constructor(readonly home: string, missing: readonly string[]) {
    super(`AWS Emulator is not running: ${home} is missing ${missing.join(", ")}`);
    this.name = "EmulatorNotRunningError";
  }
}

const INSTALL_HINT = [
  "Start it in another terminal:",
  "  aws-emulator                      # serves https://127.0.0.1:9297",
  "or install it first, see the getting started guide:",
  "  https://docs.aws.amazon.com/emulator/latest/userguide/getting-started.html?trk=7fcac8e0-008e-4fe0-8e3d-f72d7381e919&sc_channel=el",
  "Another port: EMULATOR_PORT=<port> npm run dev",
].join("\n");

export function installHint(): string {
  return INSTALL_HINT;
}

/** Resolve where the emulator's files are, without reading credentials. */
export function resolveEmulator(env: NodeJS.ProcessEnv = process.env): EmulatorConfig {
  const port = Number.parseInt(env.EMULATOR_PORT ?? "9297", 10);
  if (!Number.isInteger(port) || port <= 0 || port > 65535) {
    throw new Error(`EMULATOR_PORT must be a port number, got ${env.EMULATOR_PORT ?? ""}`);
  }
  const home = env.EMULATOR_HOME ?? join(homedir(), ".aws", "emulator", String(port));
  const files = { config: join(home, "config"), credentials: join(home, "emulator_credentials"), ca: join(home, "ca.pem") };
  const missing = Object.entries(files)
    .filter(([, p]) => !existsSync(p))
    .map(([name]) => name);
  if (missing.length > 0) throw new EmulatorNotRunningError(home, missing);

  // The config file is an INI; the SDK's fromIni reads credentials, but region and
  // endpoint are simplest to pull out ourselves so every client gets them explicitly.
  const config = readFileSync(files.config, "utf8");
  const region = /^\s*region\s*=\s*(\S+)/m.exec(config)?.[1] ?? "us-east-1";
  const endpoint = /^\s*endpoint_url\s*=\s*(\S+)/m.exec(config)?.[1] ?? `https://127.0.0.1:${port}`;
  return { port, home, endpoint, region, credentialsFile: files.credentials, caFile: files.ca };
}

export interface AwsClients {
  readonly sqs: SQSClient;
  readonly dynamo: DynamoDBClient;
  readonly s3: S3Client;
  readonly events: EventBridgeClient;
  readonly cloudwatch: CloudWatchClient;
  readonly config: EmulatorConfig;
}

export function createClients(config: EmulatorConfig): AwsClients {
  const ca = readFileSync(config.caFile);
  const agent = new Agent({ ca, keepAlive: true, maxSockets: 32 });
  const requestHandler = new NodeHttpHandler({ httpsAgent: agent });
  const credentials = fromIni({ filepath: config.credentialsFile, profile: "default" });
  const base = { region: config.region, endpoint: config.endpoint, credentials, requestHandler };
  return {
    sqs: new SQSClient(base),
    dynamo: new DynamoDBClient(base),
    s3: new S3Client({ ...base, forcePathStyle: true }),
    events: new EventBridgeClient(base),
    cloudwatch: new CloudWatchClient(base),
    config,
  };
}

/** `aws-emulator -v` first line, or "unknown"; never throws. */
export function emulatorBuild(): string {
  try {
    const out = execFileSync("aws-emulator", ["-v"], { encoding: "utf8", timeout: 5000, stdio: ["ignore", "pipe", "ignore"] });
    return out.split("\n")[0]?.replace("Version: ", "").trim() || "unknown";
  } catch {
    return "unknown";
  }
}
