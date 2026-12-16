# Chaos Pub

An SQS fidelity test dressed as a pub game. You are the bartender in a low-poly London ale house. Every drink order is a message in a FIFO queue grouped by patron, tabs live in a DynamoDB table with an idempotency condition, receipts are versioned S3 objects on the picture wall, happy hour arrives through an EventBridge rule, and the scoreboard reads from CloudWatch. All of it runs against [AWS Emulator](https://github.com/aws/aws-emulator) on your machine; no AWS account is used.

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
| `npm run night -- --seed 42` | a reproducible night: same patrons, same arrivals, same orders |
| `PUB_NIGHT_SECONDS=90 npm run dev` | a shorter night (default 240 seconds) |
| `PUB_OFFER_SECONDS=4 npm run dev` | "one for yourself" every 4 seconds instead of 25, to see the drunk tiers quickly |
| open `http://127.0.0.1:5173/?corner&inspector=ALARM` | dev views: `corner` frames the inspector; `inspector=OK|ALARM|INSUFFICIENT_DATA` forces his pose on the client; `topdown` is the layout camera; `close&stool=N` (`&side=M` slides the camera along the bar) frames one stool; `behind` and `front` frame the bartender; `bartender=pour|serve|drink|slump` forces his action; `probe` exposes the scene on `window.__pubScene` |
| open `http://127.0.0.1:5173/?booth=1` | booth mode: the bartender plays itself and a new night starts 15 s after closing; `PUB_BOOTH=1` on the server does the same without the query |
| `./node_modules/.bin/impeccable detect http://127.0.0.1:5173/` | the HUD audit the PRD requires; 0 findings on the live game |
| `npm test` | unit tests plus integration tests that start their own emulator on a free port |
| `npm run typecheck` | strict TypeScript across all three packages |

The characters are Quaternius "Ultimate Modular Men/Women" glTF models (CC0, about 33 MB in `web/public/models/quaternius/`, licence included); how they are driven is in `docs/character-design.md` section 14.

Configuration is three environment variables: `EMULATOR_PORT` (default `9297`), `EMULATOR_HOME` (default `~/.aws/emulator/<port>`), `PUB_SEED`.

## Layout

```
shared/   WebSocket protocol types, drinks, prices, BAC bands
server/   back office: emulator connection, bootstrap, simulation, WebSocket
web/      front of house: React, Vite, React Three Fiber, zustand
```

The browser never talks to AWS. The back office reads the emulator's `config`, `emulator_credentials` and `ca.pem`, builds one HTTPS agent that trusts that per-boot CA, and streams the scene over a WebSocket at 10 Hz.

![Architecture: browser, back office, and the emulated resources each player action touches](docs/architecture.png)

Source: `docs/architecture.d2` (render with `d2 --sketch --layout elk docs/architecture.d2 docs/architecture.png`). A wide, AWS-style version for slides (white background, official service icons) is `docs/architecture-wide.png` (source `docs/architecture-wide.d2`).

## Milestones

1. Skeleton: repo, bootstrap, WebSocket echo, empty bar with lamp and counter. **Done.**
2. Core loop: patrons order, you take and serve, tabs and receipts, settle and leave. **Done.**
3. Chaos: BAC bands, wrong drink, drops, double-charge protection, slump, DLQ walkouts. **Done.**
4. Happy hour, polaroid wall, inspector and metrics, closing screen, fidelity report. **Done.**
5. Polish: fun beats, sound, reduced motion, impeccable clean, booth mode.

![Booth mode, night in full swing](docs/milestone-5-booth.png)

## Playing

You stand in front of one stool; Left and Right (or A and D) walk you along the bar. Orders come off the queue by themselves and land as tickets on the bar in front of the patron who ordered, each with a ring that drains over the 8-second visibility timeout. Walk to a ticket and press Space to pick it up (one in hand at a time), then Enter in front of that patron to pour and serve: the tab is charged with an idempotency condition, a receipt is written to S3, the message is deleted. Leave a ticket too long and it goes cold: the message comes back on the bar with "again?" and a higher receive count; the fourth time the patron walks out. Enter in front of a patron holding a gold bill settles them (or click them). W drinks water. Five stools, 12 to 14 patrons a night, 4 real minutes.

Every 25 seconds or so a patron offers you one for yourself; answer with 1 to 4 (beer, wine, cola, water), and you cannot refuse. Tipsy (BAC 30) pours slower and sometimes picks the wrong drink, which the patron refuses, so the order comes back after the 8-second timeout. Drunk (60) drops glasses (£2.00 breakage, a spill on the floor) and sometimes forgets to delete a served order; when it comes back the tab's idempotency condition refuses the second charge. Wasted (85) is an 8-second slump: nothing gets served, patrons stack up. Water is always -20. H rings happy hour once a night: a free round for everyone through EventBridge and half-price ales and wine for a pub hour. The picture wall on the right shows the newest receipts from S3; click one to read it. At 02:00 the closing screen shows the score and how many of the ten emulator behaviours matched AWS. M turns sound on (clinks, a pour, a glass breaking, the happy hour bell; all synthesised, off by default). Reduced motion turns off the lamp sway, the camera tilt and the bartender's wobble.

## What the emulator does differently here (builds 1.0.322 and 1.0.265, with 1.0.54 for comparison)

Found by this project's tests and recorded in `PRD.md` section 8. The game probes each of these at runtime and reports what it saw on the closing screen (D39), so it runs on any of these builds. On 1.0.322 all 38 tests pass and the game behaves as it does on 1.0.265 (fidelity 8 of 10); where 1.0.265 is named below, 1.0.322 does the same unless noted.

- EventBridge **rule to SQS target**: on 1.0.54 a standard queue target delivered (FIFO targets and input transformers did not); on 1.0.265 and 1.0.322 `PutEvents` is accepted but **nothing reaches the queue**. Happy hour still happens: when the announcements queue stays empty the back office sends the free round itself.
- SQS **redrive policy**: stored but never applied on 1.0.54 (the game walked the patron out itself at receive 4); **applied on 1.0.265** (the fourth receive never returns the message; the game finds it by polling the walkouts queue every 2 seconds, D37).
- `ChangeMessageVisibility` and `PurgeQueue`: `NotImplemented` (HTTP 501) on 1.0.54; **both work on 1.0.265**. A refused or dropped drink comes back on the bar at once instead of after the 8-second timeout; startup and closing time purge the orders queue instead of receive-and-delete. The game tries each and falls back.
- Content-based deduplication **works** on both, which is why every order body carries a per-night nonce.
- S3 cross-origin fetch of a presigned URL fails on both, for different reasons: 1.0.54 sent **no CORS headers** after `PutBucketCors`; 1.0.265 answers **403 `SignatureDoesNotMatch` whenever the request carries an `Origin` header** (`X-Amz-SignedHeaders=host`; other unsigned headers are fine). `OPTIONS` preflight is 501 on both. The tests do not cover this, so it has not been re-checked on 1.0.322. The back office fetches receipts and serves them same-origin.
- CloudWatch alarms **do evaluate** (`OK` to `ALARM` with an AWS-worded reason) and `GetMetricStatistics` returns what was put. The inspector in the corner is that alarm.

Avoided by design: SNS (fan-out does not deliver), Lambda (no code runs), Kinesis, DynamoDB TTL, S3 Range reads. Everything else the game calls was probed first with the AWS Emulator skill's `probe.py`.
