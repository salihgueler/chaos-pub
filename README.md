# Chaos Pub

An SQS fidelity test dressed as a pub game. You are the bartender in a low-poly London ale house. Every drink order is a message in a FIFO queue grouped by patron, tabs live in a DynamoDB table with an idempotency condition, receipts are versioned S3 objects on the picture wall, happy hour arrives through an EventBridge rule, and the scoreboard reads from CloudWatch. All of it runs against [AWS Emulator](https://example.invalid) on your machine; no AWS account is used.

The design is in `PRD.md`. This README is the two-minute start.

## Start

You need Node 22 or newer and the emulator installed (`aws-emulator -v` prints a version; install steps are in the AWS Emulator skill or the back office's own error message when it is missing).

Terminal 1:

```bash
aws-emulator
```

Terminal 2, in this folder:

```bash
npm install
npm run dev
```

`npm run dev` creates the AWS resources (idempotent), starts the back office on `127.0.0.1:8787`, and opens the bar at [http://127.0.0.1:5173](http://127.0.0.1:5173). If the emulator is not running, the back office prints how to start it and exits; it does not retry.

Other commands:

| Command | What it does |
|---|---|
| `npm run bootstrap` | create the resources and exit |
| `npm run night -- --seed 42` | a reproducible night (milestone 2) |
| `npm test` | unit tests plus integration tests that start their own emulator on a free port |
| `npm run typecheck` | strict TypeScript across all three packages |

Configuration is three environment variables: `EMULATOR_PORT` (default `9297`), `EMULATOR_HOME` (default `~/.aws/emulator/<port>`), `PUB_SEED`.

## Layout

```
shared/   WebSocket protocol types, drinks, prices, BAC bands
server/   back office: emulator connection, bootstrap, simulation, WebSocket
web/      front of house: React, Vite, React Three Fiber, zustand
```

The browser never talks to AWS. The back office reads the emulator's `config`, `emulator_credentials` and `ca.pem`, builds one HTTPS agent that trusts that per-boot CA, and streams the scene over a WebSocket at 10 Hz.

## Milestones

1. Skeleton: repo, bootstrap, WebSocket echo, empty bar with lamp and counter. **Done.**
2. Core loop: patrons order, you take and serve, tabs and receipts, settle and leave.
3. Chaos: BAC bands, wrong drink, drops, double-charge protection, slump, DLQ walkouts.
4. Happy hour, polaroid wall, inspector and metrics, closing screen, fidelity report.
5. Polish: fun beats, sound, reduced motion, impeccable clean, booth mode.

![Milestone 1: the empty bar](docs/milestone-1-empty-bar.png)

## What the emulator cannot do here

On build `1.0.54` the game avoids `PurgeQueue` (not implemented; closing time drains the queue), SNS (fan-out to SQS does not deliver), Lambda (no code runs), Kinesis, DynamoDB TTL and S3 Range reads. Everything else it uses was probed first; see the AWS Emulator skill's `probe.py`.
