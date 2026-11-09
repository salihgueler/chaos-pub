# Chaos Pub: PRD

Version 0.8, 2026-11-09. Owner: Salih. Status: v1 design final; milestones 1 to 4 built. Emulator findings folded into sections 5, 6.4, 6.7, 8 and 12 (D27 to D33). All ten fidelity behaviours now have a measured verdict.

## 1. What this is

Chaos Pub is a small 3D game that runs entirely on a laptop against the AWS Emulator. The player is the bartender of a dark-wood London ale house. Patrons sit at the bar and order drinks; every order is a message on an SQS FIFO queue, every tab is a DynamoDB item, every receipt is an S3 object, happy hour arrives through EventBridge, and the night's numbers go to CloudWatch. The bartender gets drunk over the evening and starts dropping glasses, which is how the game teaches visibility timeouts, redelivery, idempotent writes and dead-letter queues without saying any of those words out loud.

Two audiences. Developers at a booth or in a workshop, who see real AWS API calls behind a joke. The emulator team, who get a sustained, mixed-service workload with known-correct expected behaviour, so every divergence is a bug report with a repro.

## 2. Goals and non-goals

Goals

- Playable in under two minutes from `git clone`: start the emulator, `npm install`, `npm run dev`, open the browser.
- Every game mechanic maps to one AWS behaviour the player can see happening (section 6).
- Runs with no AWS account, no network, no Docker. The emulator binary is the only dependency outside npm.
- Verified against emulator builds `1.0.54-prod.20261026` and `1.0.265`; probes the behaviours that changed between them at runtime and records the build it ran on in the HUD.
- Fun first. If a mechanic is correct but not funny, cut it.

Non-goals

- Deploying to real AWS. The code uses the standard SDK and would work, but nothing in v1 targets it.
- Multiplayer, persistence between sessions, accounts, leaderboards beyond the current night.
- Lambda, SNS, Kinesis. Not implemented or not delivering on the current build; using them turns the game into a bug report.
- Photoreal rendering or imported 3D models. Everything is procedural geometry.

## 3. Inspiration and look

Reference photo: The Grapes ale house (attached to the brief). What we take from it:

- A curved mahogany bar front with a brass rail, the bartender inside the horseshoe, four to six round stools with dark green cushions on the outside.
- One large stained-glass pendant lamp over the bar (amber, green, red, cream panes) as the main warm light; two smaller pink-and-amber ones on the right wall.
- Dark wood panelling to shoulder height, deep teal plank ceiling, brass taps, a mirrored back bar with bottles.
- A chalkboard on the left headed "ALES..." that becomes the live menu and prices; a second chalkboard on the back wall that becomes the happy hour notice.
- A gallery of framed pictures on the right wall. In the game these frames are the polaroid wall: each frame shows the latest receipt from S3.
- A gilt-lettered fascia over the bar. Ours reads "CHAOS PUB", "FIFO ALE", "TAB HOUSE".

Camera is fixed, third person from the bartender's side: it sits behind and above the bartender's shoulder inside the horseshoe, looking out over the bar at the stools. The bartender stays in frame from behind so the sway, the drop and the slump are visible. The photo's elements are mirrored to the inside view: pendant lamp top-centre, taps in the foreground, chalkboard menu on the left, picture wall (polaroids) on the right. No orbit or zoom in v1. Reduced motion disables the drunk tilt and lamp sway.

Rendering: three.js through React Three Fiber. Low-poly geometry, flat colours, no textures. Glasses are small cylinders tinted by drink. Spills are flat dark discs that fade.

Palette and light

- Mahogany bar `#4a2a1c` with a brass rail `#b8893a`; wood panelling `#3b2316`; teal plank ceiling `#1f4a4a`; dark green stool cushions `#2f4a2e`; cream wall above the panelling `#d9cbb0`.
- Two lights only: one warm point light from the pendant (amber, a 2800 K feel) and a dim cool fill from the ceiling. Soft shadows on the bar top only.
- The pendant is a cone of six coloured panes (amber, green, red, cream, amber, green) built from thin boxes with emissive material, so the stained glass reads without a texture.

People

- Capsule bodies 1.1 m tall on stools, sphere heads, no faces.
- Patrons get one of eight flat coat colours and one of three hat shapes (flat cap, beanie, none) so they are tellable apart, plus a floating name tag in the HUD style.
- Mood is posture: upright (waiting), leaning on the bar (content), two angled cylinders across the chest as crossed arms (impatient), standing (leaving).
- The bartender wears a white shirt, black waistcoat and a towel on the shoulder (a small flat box). Drunkenness is a slow sine sway of the whole bartender group that grows with BAC; the camera tilts up to 4 degrees at BAC 100.

Speech bubbles and tickets

- drei `Html` overlays anchored to heads: a rounded bubble, white on dark, with the drink glyph (four simple SVGs: pint, wine glass, bottle, tumbler) and the order number. The border turns red when patience runs out; a small bill glyph means they want to pay.
- The in-flight ticket on the bar is a cream card with the drink glyph and a thin ring that drains over the 8-second visibility timeout. This ring is the most important visual in the game: it is the visibility timeout made visible.
- A redelivered ticket slides in from the left with an "again?" label.

Composition from the bartender's side

- The horseshoe opens toward the camera; the five stools sit along the far curve left to right, so all five patrons are in frame at once.
- Taps and the till sit on the near counter edge at the bottom of the frame.
- Chalkboard menu on the left wall; happy hour board on the back wall above the mirror and bottles; polaroid wall on the right with 8 frames in two rows; pendant centred above the bar; two small lamps on the right.
- The fascia reads "CHAOS PUB", "FIFO ALE", "TAB HOUSE" in gilt over the back bar, facing the camera.
- One fixed composition, tuned like a photo.

Typography in the HUD: Amazon Ember, with a system sans-serif fallback, 14 px minimum. Chalkboard text uses a chalk-style web font or Ember in off-white with reduced opacity.

## 4. Architecture

Two processes in one repo, started together by `npm run dev`.

Back office (`server/`): Node 22, TypeScript strict, AWS SDK for JavaScript v3. Owns every AWS call, the simulation clock, the bartender's state and the patron generator. Reads the emulator's own files from `~/.aws/emulator/<port>/` (`config`, `emulator_credentials`, `ca.pem`), builds one HTTPS agent trusting that CA, and never disables TLS verification. Exposes one WebSocket for the scene state and player actions, and one `GET /health`.

Front of house (`web/`): React, Vite, TypeScript strict, React Three Fiber, drei for helpers, zustand for the scene store. Renders what the back office sends; sends player actions back. Holds no AWS credentials and makes no AWS calls.

Why the split: the browser would need the self-signed CA installed and credentials in page memory to call the emulator directly. The back office is also the honest shape of a real system, where the game server, not the client, talks to the queue.

Bootstrap (`server/src/bootstrap.ts`): on start, creates every AWS resource in section 5 if it does not exist, in order, and waits for the DynamoDB table to be `ACTIVE`. Idempotent; safe to run twice. Logs each resource and ARN. Also runs standalone as `npm run bootstrap`.

Configuration: `EMULATOR_PORT` (default 9297), `EMULATOR_HOME` (default `~/.aws/emulator/<port>`), `PUB_SEED` for a reproducible night. Nothing else.

## 5. AWS resources (all created by bootstrap)

| Resource | Name | Purpose | Settings |
|---|---|---|---|
| SQS FIFO queue | `chaos-pub-orders.fifo` | every drink order | `FifoQueue=true`, `ContentBasedDeduplication=true`, `VisibilityTimeout=8`, `ReceiveMessageWaitTimeSeconds=5`, redrive to the DLQ with `maxReceiveCount=3` |
| SQS FIFO queue | `chaos-pub-walkouts.fifo` | dead-letter queue: orders that failed three times, the patron walked out | FIFO, no redrive |
| DynamoDB table | `chaos-pub-tabs` | one item per patron: name, seat, drinks served, amount owed, status | key `patronId` (S), on-demand, no index (Query on an index is not implemented on this build) |
| S3 bucket | `chaos-pub-receipts` | one object per served drink under `receipts/<patronId>/<n>.txt`, metadata `drink`, `price`, `servedAt`, `bartenderBac` | versioning enabled |
| EventBridge bus | `chaos-pub` | happy hour and last call events | default settings |
| EventBridge rule | `chaos-pub-happy-hour` | pattern `{"source":["chaos-pub"],"detail-type":["HappyHour"]}` | sole target: `chaos-pub-announcements` (standard queue); the back office fans each event out to the FIFO queue in the patron's group. On 1.0.54 a FIFO target delivers nothing and input transformers are not applied (D27), so the PRD 0.3 transformer path is gone |
| CloudWatch metrics | namespace `ChaosPub` | `DrinksServed`, `Redeliveries`, `Spills`, `Walkouts`, `BartenderBAC`, `TabsSettled` | `PutMetricData` every 5 seconds and on each event |
| CloudWatch alarm | `chaos-pub-too-many-walkouts` | `Walkouts` sum over 60 s above 3 | state shown in the HUD as the health inspector's mood |

Not used on purpose: `PurgeQueue` (not implemented; closing time drains the queue by receive-and-delete), SNS, Lambda, Kinesis, DynamoDB TTL, S3 Range reads.

## 6. Gameplay

### 6.1 The night

A night lasts 4 real minutes, shown as 18:00 to 02:00 on a clock over the bar (30 seconds per pub hour). Five stools. 12 to 14 patrons arrive over the night on a Poisson schedule peaking around "22:00" (the 2-minute mark); nobody new arrives after "01:00", so the last half minute is settling tabs. The night ends at "02:00" with a closing routine. The score is the till (sum of settled tabs) minus breakages, with a bonus for zero walkouts. Night length is a setting; 4 minutes is the default.

### 6.2 Patrons

Each patron has a name, a seat, a favourite drink and a patience value. The 14 names are fixed: Maggie, Des, Priya, Len, Ade, Florence, Tariq, Bea, Gordon, Ivy, Kwame, Sheila, Ronnie, Nell. Favourite drinks are weighted beer 50, wine 25, cola 20, water 5, with a 30 percent chance per order to deviate from the favourite. Patience is 12 to 20 seconds. On arrival the back office writes their tab item (`status=OPEN`, `owed=0`). They order on a timer: each order is `SendMessage` to the FIFO queue with `MessageGroupId=<patronId>` and body `{patronId, drink, orderNo}`. A patron with an unserved order shows a speech bubble; after `patience` seconds without service the bubble turns red. If their order is received and not deleted three times (24 seconds at the 8-second visibility timeout) it lands in the DLQ and they stand up and leave without paying (`status=WALKED_OUT`, their tab is lost). The walkout is the DLQ event itself, not a separate timer.

About every 25 seconds a seated patron offers the bartender "one for yourself" (roughly 9 offers a night); see 6.4.

When a patron has had their fill (2 to 3 drinks) they ask for the bill. The player clicks them to settle: the back office reads the tab, writes `status=SETTLED` with a conditional expression on `status=OPEN`, adds the amount to the till, and the patron leaves happy. With 12 to 14 patrons on five stools, seats turn over about every 70 seconds.

### 6.3 Drinks and prices

| Drink | Price | Effect on the bartender when they drink it |
|---|---|---|
| Beer | 5.50 | BAC +15 |
| Red wine | 7.00 | BAC +25 |
| Cola | 3.00 | BAC +0 |
| Water | 0.00 | BAC -20 |

Prices live on the chalkboard and in the back office, shown in pounds. Breakage costs 2.00 per dropped glass. Happy hour halves beer and wine for 30 seconds.

### 6.4 The bartender (the player)

The bartender stands in front of one stool at a time and walks along the bar (D38). Actions each have a keyboard shortcut and a labelled HUD button; patrons holding a bill are also clickable. No drag, no pointer lock.

The bar pulls orders off the queue by itself: every half second one `ReceiveMessage` for what FIFO will hand over, capped so that tickets on the bar plus the one in hand never exceed two (the SQS consumer rule: receive only what you can process before the visibility timeout). Each received order becomes a ticket lying on the bar in front of the patron who placed it, with the 8-second visibility ring draining. A ticket nobody picks up in time goes cold, SQS makes the message visible again, and it comes back on the bar with the next receive count; the fourth time the patron walks out. The rest of the queue waits, visible, and shows in the HUD's waiting count and in the patrons' bubbles.

| Action | Key | What happens |
|---|---|---|
| Move | Left and Right (or A and D), or click a stool's patron | One stool per press; the tag of the patron in front gets a brass edge. Walking takes 0.4 s per stool at BAC 0, 0.8 s when wasted, and actions are refused mid-walk. |
| Pick up | Space | Takes the ticket lying in front of the patron you stand at into your hand. One ticket in hand at a time. With no ticket there, the feed says why: they have not ordered, their order is still in flight on the queue, they want the bill instead, or you are holding someone else's. |
| Pour and serve | Enter, in front of that patron | Pours (1 to 3 s depending on BAC) and hands the glass across. On the hand-over: `UpdateItem` on the tab with `ADD owed :price, drinks :one, charged :orderId` and the condition `NOT contains(charged, :orderId)` (idempotency keyed on the SQS `MessageId`, which is stable across redeliveries), `PutObject` for the receipt, then `DeleteMessage`. Enter in front of a different patron tells you whose ticket you hold. |
| Settle a tab | Enter in front of a patron holding a bill, or click them | Walks over if needed, then conditional `status=OPEN` to `SETTLED`; till increases. |
| Answer "one for yourself" | 1 beer, 2 wine, 3 cola, 4 water | Only available while an offer is open, from anywhere along the bar. The bartender cannot pour themselves a beer or wine unprompted; temptation always arrives from a patron, and the offer cannot be refused. |
| Drink water | W | Always available, no patron needed, costs 2 seconds of serving time. |
| Ring happy hour | H | Once per night; see 6.6. |
| Mute | M | Sound toggle; muted by default. |

The core loop is four keys (Left, Right, Space, Enter) so a booth visitor gets it in ten seconds: walk to the ticket, pick it up, serve.

BAC decays by 1 point every 4 seconds on its own (60 over the night). Accepting beer on every offer lands around 75 (drunk) by midnight; wasted needs wine as well. Tuned so a greedy player reaches the funny bands but has to work a little for the last one.

### 6.5 Drunkenness and chaos

BAC is 0 to 100 and drives the fun. Each band adds effects; they stack.

| BAC | Band | What happens | AWS behaviour it exposes |
|---|---|---|---|
| 0 to 29 | Sober | pours fast, steady walk | baseline |
| 30 to 59 | Tipsy | pour takes longer, bartender sways; 10 percent chance per serve to pick the wrong drink. Wrong drink: patron refuses, glass goes back, order is not deleted and becomes visible again after the timeout | visibility timeout and redelivery; the ticket ring runs out and the same ticket pops back onto the bar |
| 60 to 84 | Drunk | 25 percent chance per serve to drop the glass (breakage 2.00, spill disc on the floor, serve fails, message not deleted). 15 percent chance to serve the drink but forget to delete the message, so it is redelivered and the bartender tries to charge twice. The second `UpdateItem` fails on the idempotency condition and the HUD shows "tab protected" | redelivery after a successful side effect; `ConditionalCheckFailedException` as the thing that saved the patron from double billing |
| 85 to 100 | Wasted | bartender slumps on the bar for 8 seconds, cannot act; stools fill, speech bubbles go red; orders exceed `maxReceiveCount` and land in the DLQ, patrons walk out. On coming round BAC drops to 70 and the bartender hiccups the queue depth aloud | dead-letter queue, `ApproximateNumberOfMessages` climbing, the alarm firing |

Scripted fun beats, six in v1, each firing at most once per night and only in its band so they stay funny:

1. Beer poured into a wine glass, served with full confidence; the patron drinks it anyway (tipsy).
2. Settling a tab that is already settled (second click); the condition fails and the bartender shrugs (any band).
3. The pendant lamp sways above BAC 70.
4. The chalkboard misspells itself above BAC 90.
5. Drinking water makes the bartender straighten up with a sigh and the camera un-tilts.
6. Waking from a slump, the bartender reads the queue depth as a hiccup ("...seven orders?").

Cut from v1: anything involving the inspector speaking.

### 6.6 Happy hour

Once per night the player rings the bell. The back office calls `PutEvents` on the `chaos-pub` bus once per seated patron with `detail-type=HappyHour` and `patronId` in `detail`. The rule's input transformer sets the FIFO `MessageGroupId` from `detail.patronId`, so each patron's free round arrives in their own group. If the transformer does not work on the emulator, the fallback kept in the code is one event to a standard `chaos-pub-announcements` queue which the back office fans out to the FIFO queue itself; the HUD names which path ran. The chalkboard flips to half price for 30 seconds; patrons cheer. This is the only cross-service delivery that works on the current build, so it is the one moment where the queue fills without the player or a patron sending anything, and whether input transformers work on a FIFO target is itself a finding.

### 6.7 Polaroid wall

Every receipt object becomes a frame on the right wall. The wall shows the newest 8 receipts by `ListObjectsV2` on the `receipts/` prefix, rendering patron, drink, price and the bartender's BAC at the time as a shaky handwritten line. Clicking a frame fetches the object through the back office's same-origin `/receipt?key=` route (which presigns the GET, fetches it through the trusted agent, and returns the bytes plus the presigned URL in a header), and shows it large. The browser cannot fetch the presigned URL directly: the emulator sends no CORS headers (D32). Because versioning is on, a corrected receipt (after a wrong-drink refund) keeps its first version, and the frame shows "corrected" with a little tear.

### 6.8 Metrics and the inspector

A small figure in the corner is the health inspector, whose mood is the CloudWatch alarm state: `OK` reading a paper, `ALARM` standing up with a clipboard. `GetMetricStatistics` fills a tiny chart in the HUD with drinks served and redeliveries per minute. Everything on the scoreboard comes from CloudWatch, not from an in-memory counter, so a divergence between the two is itself a finding.

### 6.9 Closing time

At 02:00: remaining orders are drained by receive-and-delete (no `PurgeQueue` on this build; the HUD says so), open tabs are settled or marked walkouts, the till is announced, the walkouts queue depth is read and shown as "left without paying", and the night's receipts are counted from S3. The bartender locks up. The closing screen shows the score and one line about the emulator ("Ran on AWS Emulator 1.0.54: 9 of 10 behaviours matched AWS") with a small "details" toggle that expands to the list in section 8. Nothing about fidelity appears during play.

### 6.10 Sound

A handful of clips: glass clink, pour, glass break, cheer for happy hour, bell. Muted by default, one toggle (M). Reduced motion does not affect sound.

### 6.11 HUD layout

Everything is DOM over the canvas, audited with `impeccable detect`. Ember, 14 px minimum.

- Top-left: the clock (18:00 to 02:00) and the till in pounds.
- Top-right: emulator build and port in small type.
- Bottom-centre: the action bar with the seven labelled buttons and their keys.
- Left edge: a vertical BAC meter with the four band labels.
- Right edge: the metrics strip (drinks served, redeliveries, walkouts, read from CloudWatch) and the inspector's mood icon.
- Offers from patrons appear as a card above the action bar with the four drink buttons; no modal, play continues behind it.

### 6.12 Booth mode

`?booth=1` makes the bartender autopilot (take, serve, accept every offer) and restarts a new night 15 seconds after the closing screen, so a laptop on a table runs itself all day. Nothing else changes. Milestone 5.

## 7. Technical requirements

- TypeScript strict in both packages; no `any`, no `@ts-ignore`.
- Exact pinned dependency versions and a committed lockfile.
- Frontend: React, Vite, `three`, `@react-three/fiber`, `@react-three/drei`, `zustand`. Load the frontend-design skill and the Vercel React best-practices skill when available; audit the HUD (the DOM part) with `impeccable detect` until clean. The canvas itself is outside impeccable's reach.
- Backend: Node 22, `@aws-sdk/client-sqs`, `client-dynamodb`, `client-s3`, `client-eventbridge`, `client-cloudwatch`, `s3-request-presigner`, `ws`. One HTTPS agent built from `ca.pem`; credentials and region from the emulator's `config` and `emulator_credentials` through `fromIni`.
- Tests: Vitest. Unit tests for the simulation (BAC bands, patron patience, scoring, arrival curve) with no AWS. Integration tests start an emulator on `-p 0` in `beforeAll`, run bootstrap, and assert the ten behaviours in section 8 directly. `npm test` runs both and is the gate before every commit; no CI in v1.
- Performance: 60 fps on an M-series Mac at 1440p with five seated patrons and 14 over the night; the back office polls the queue with one long-poll loop, not a timer. Server-authoritative state snapshots over WebSocket at 10 Hz plus discrete events; `PutMetricData` batched every 5 seconds.
- Accessibility: every player action has a keyboard shortcut and a visible label; the HUD respects reduced motion by disabling the lamp sway and camera tilt; colour is never the only signal (speech bubbles also change icon).
- Repo: `chaos-pub/` with `web/`, `server/`, `shared/` (types for the WebSocket protocol), root `package.json` with workspaces, `README.md` with the two-minute start.
- First run, as the README states it, after the emulator is installed: `aws-emulator` in one terminal; `npm install` and `npm run dev` in the repo. `npm run dev` runs bootstrap, starts the back office and opens the browser at `http://localhost:5173`. If the emulator is not running, the back office prints the install line from the AWS Emulator skill and exits with a clear message; it does not retry. `npm run night -- --seed 42` for a reproducible night. `npm test` for the gate. The sequence mirrors the skill's start sequence on purpose.

## 8. Emulator fidelity report

The game keeps a list of expectations and ticks or crosses them during play, shown on the closing screen and written to `fidelity-report.json`:

1. FIFO order preserved within a `MessageGroupId`.
2. Groups interleave: a stuck patron never blocks another patron's order. **Verified on 1.0.54: matches AWS.** With Maggie's message in flight, Des's order is delivered and Maggie's second order is held until her first is deleted.
3. A received, undeleted message reappears after `VisibilityTimeout`, and the rest of its group waits until then. **Verified on 1.0.54: matches AWS.** The message returns first with `ApproximateReceiveCount` 2 and a new receipt handle; its group waited.
4. Content-based deduplication drops an identical order sent twice within the window. **Verified on 1.0.54: works** (same `MessageId` returned, one message queued). Consequence: order bodies carry a per-night nonce, or a restarted night with the same seed loses its first round to the previous night's identical bodies (D29).
5. The fourth receive of the same message goes to the DLQ at `maxReceiveCount=3`. **1.0.54: the redrive policy is stored but never applied** (the receive count climbs past 3 and nothing moves; the game dead-letters by hand at receive 4, D28). **1.0.265: applied, matches AWS** (receives `[1,2,3]`, then the message is in the DLQ; the game finds it by polling the walkouts queue, D37). `ChangeMessageVisibility` is `NotImplemented` on 1.0.54 (a refused drink waited out the timeout, D30) and works on 1.0.265 (it comes back at once).
6. `UpdateItem` with a failing condition returns `ConditionalCheckFailedException` and changes nothing.
7. EventBridge rule delivers `PutEvents` to an SQS target. **1.0.54: delivers to a standard queue** (default and custom bus); a FIFO target delivers nothing, with or without `SqsParameters`; an input transformer delivers nothing (D27). **1.0.265: delivers nothing at all**; `PutEvents` returns an EventId and no failure, the rule is ENABLED with the right pattern and target, and the queue accepts a direct `SendMessage`, but the announcements queue stays empty. The game then sends the free round itself (D39).
8. S3 versioning keeps the previous receipt after an overwrite; presigned GET resolves.
9. CloudWatch `GetMetricStatistics` returns what `PutMetricData` sent; the alarm transitions to `ALARM` above the threshold. **Verified on 1.0.54: matches AWS.** `OK` to `ALARM` on its own after the fourth walkout, with an AWS-worded reason; `GetMetricData` and alarm history work too.
10. `PurgeQueue` and `ChangeMessageVisibility`: `NotImplemented` on 1.0.54 (closing time drained by receive-and-delete); both work on 1.0.265 (closing time purges; the game tries each and falls back).

All ten items have a verdict, and the game reports the one it observed on the night rather than a fixed one (D39). On 1.0.54: 7 matched, 5 and 7 differed, 10 was not implemented. On 1.0.265: 8 match (5 and 10 now do), 7 differs the other way (nothing delivered), and items 5, 7 and 10 read `unverified` on a night that never exercised them. New knowledge for the emulator team from 1.0.54 (milestone 2): dedup works (4); redrive stored but not applied (5); EventBridge reaches standard queues only and ignores input transformers (7); `ChangeMessageVisibility` is `NotImplemented`; S3 sends no CORS headers so a browser cannot fetch a presigned URL cross-origin (D32). From 1.0.265 (2026-11-09): redrive, `ChangeMessageVisibility` and `PurgeQueue` now work; the EventBridge rule to a standard SQS target regressed to delivering nothing; a presigned S3 GET returns 403 `SignatureDoesNotMatch` when the request carries an `Origin` header even though `X-Amz-SignedHeaders=host` (other unsigned headers such as `Referer` or `Accept` are fine), so browsers still cannot fetch presigned URLs cross-origin (D39).

## 9. Milestones

1. Skeleton (day 1): repo, workspaces, bootstrap creates all resources against a running emulator, WebSocket echo, empty bar scene with lamp and counter. **Done 2026-10-29.**
2. Core loop (day 2): patrons arrive and order, take and serve work end to end, tabs update, receipts land, settle and leave. Integration tests 1, 4, 5, 6, 7, 8. **Done 2026-10-29**; 4 added early because dedup surfaced on the first restart.
3. Chaos (day 3): BAC, bands, wrong drink, drop, double-charge protection, wasted slump, DLQ walkouts, water. Integration tests 2, 3, 4. **Done 2026-10-29.**
4. Happy hour, polaroid wall, inspector and metrics, closing screen, fidelity report (day 4). **Done 2026-10-29.** One visual gap carried to milestone 5: the menu chalkboard's drei `Html` never mounts while the notice beside it does (same props, no error); prices show on the happy hour notice and the Water tooltip meanwhile.
5. Polish (day 5): scripted fun beats, sounds, reduced motion, impeccable clean, README, booth mode (auto-restart a new night after the closing screen). **Done 2026-10-29.** The milestone 4 chalkboard gap turned out to be drei 10.7.9 with React 19.3 never committing the first `Html` in a Canvas (D34).

## 10. Open questions

None. All three grill-me rounds are resolved in section 12. Anything that comes up during the build goes in as a new D-number with its date.

## 11. Out of scope for v1, parked

Sound design beyond a few clinks, a second bartender (multiplayer), importing the real Grapes menu, kitchen orders, the inspector speaking, a Rust embedded variant of the back office (would be a strong follow-up: the same game with the emulator inside the process and no port at all). Booth mode (autopilot bartender, auto-restart) stays in milestone 5.

## 12. Decisions log (grill-me)

Round 1, 2026-10-27:

- D1 Player is the bartender; patrons are autopilot. Booth-mode autopilot bartender later.
- D2 All AWS calls run in the Node back office; the browser never holds credentials. The one exception is the read-only presigned GET for a polaroid.
- D3 All 3D assets are procedural three.js geometry.
- D4 Fixed night, 4 real minutes (18:00 to 02:00), closing screen. Length is a setting.
- D5 The bartender drinks only when a patron offers "one for yourself" (beer, wine, cola or water; cannot refuse) or by drinking water at any time.
- D6 Happy hour: `PutEvents` per seated patron, input transformer sets `MessageGroupId`; fallback is an announcements queue fanned out by the back office.
- D7 Fidelity report is one line on the closing screen with a details toggle, plus `fidelity-report.json`. Not needed for the game; kept for the team and the reveal.
- D8 Camera is fixed, third person from the bartender's side, behind and above the shoulder.
- D9 A handful of sounds, muted by default.
- D10 Code lives at `chaos-pub/` as an npm workspace (`web/`, `server/`, `shared/`), pinned versions, committed lockfile, its own git repo, talks-demo category.

Round 2, 2026-10-27:

- D11 Five stools, 12 to 14 patrons, arrivals peak at the 2-minute mark, none after 01:00, 2 to 3 drinks each.
- D12 BAC: beer +15, wine +25, cola 0, water -20; decay 1 per 4 s; offers about every 25 s; water costs 2 s.
- D13 Prices in pounds: beer 5.50, wine 7.00, cola 3.00, water 0.00, breakage 2.00, happy hour halves beer and wine for 30 s.
- D14 Chaos odds: tipsy 10 percent wrong drink; drunk 25 percent drop, 15 percent forget-to-delete; wasted 8 s slump then BAC 70; walkout is the DLQ at three receives (24 s).
- D15 Controls: Space take, Enter or click serve, click bill settles, 1 to 4 answer an offer, W water, H happy hour, M mute; all mirrored as HUD buttons.
- D16 Six scripted fun beats (section 6.5), inspector stays silent.
- D17 Polaroid click fetches the receipt by presigned GET from the browser.
- D18 Vitest unit and integration tests are a v1 gate; `npm test` before every commit.

Round 3, 2026-10-28:

- D19 Palette and light as in section 3: mahogany `#4a2a1c`, brass `#b8893a`, panelling `#3b2316`, teal ceiling `#1f4a4a`, green cushions `#2f4a2e`, cream wall `#d9cbb0`; one warm pendant point light plus a cool ceiling fill; six-pane emissive pendant; shadows on the bar top only.
- D20 People: 1.1 m capsules with sphere heads, eight coat colours, three hat shapes, posture as mood; bartender in white shirt, black waistcoat, shoulder towel; sine sway with BAC and up to 4 degrees of camera tilt.
- D21 Speech bubbles as drei `Html` with four SVG drink glyphs; cream ticket with a draining visibility ring; redeliveries slide in with "again?".
- D22 HUD layout as in section 6.11; DOM over canvas, impeccable-audited, Ember 14 px minimum.
- D23 Fixed composition from inside the horseshoe with all five stools in frame; menu left, happy hour board back, polaroids right, pendant centre, gilt fascia facing the camera.
- D24 README first run: `aws-emulator`, `npm install`, `npm run dev`; clear exit if the emulator is down; `npm run night -- --seed 42`; `npm test`.
- D25 Fourteen fixed patron names, favourites weighted beer 50, wine 25, cola 20, water 5, 30 percent deviation, patience 12 to 20 s.
- D26 Booth mode as `?booth=1`, autopilot bartender, new night 15 s after closing; milestone 5.
- D27 (milestone 2, replaces the open half of D6) EventBridge on 1.0.54 delivers to standard queues only; FIFO targets and input transformers deliver nothing. The happy-hour rule's sole target is the announcements queue and the back office fans out per patron. The HUD still names the path that ran.
- D28 (milestone 2) The redrive policy is stored but not applied on 1.0.54, so the game walks a patron out itself when their order comes back a fourth time, moves the message to the walkouts queue by hand and marks the tab `WALKED_OUT`. Fidelity test 5 asserts the current behaviour and flips when the emulator starts applying redrive. See D37 for what the game does on such a build.
- D29 (milestone 2) Content-based deduplication works, so every order body carries a per-night nonce (`night`). Two identical shouts from one patron in one night still dedup, as the design wants.
- D34 (milestone 5) With drei 10.7.9 and React 19.3 the first `<Html>` mounted in a Canvas never commits its React root; every later one does. Reproduced with no store or game in `web/src/dev/HtmlProbe.tsx` (`/?probe=html`), where the vanishing element follows whichever is first. `PubScene` mounts an empty hidden `Html` first as the workaround; remove it when the probe shows every element after a drei upgrade. Components that own drei `Html` roots are memoised on the values they show so they stop re-rendering at 10 Hz.
- D35 (post v1) Patrons moved from the section 3 mannequins (1.1 m capsule, sphere, no face) to the shared rig in `docs/character-design.md`: seated head top at about 1.68 m, faces whose brows and mouth carry the mood, arms whose pose carries the state, a fixed look per named regular (`web/src/scene/characters/archetypes.ts`) with a seeded fallback for other names. All nine steps of the design are in: rig, faces, archetypes, drinking, gaze, the bartender on the rig with a 12 cm duckboard, the inspector on the rig (reading, paper down, standing with a clipboard), and chaos reactions. `PatronState` gained `look`, `holding`, `servedAt` and `lastEvent`, all derived from existing game state; `lastEvent` carries its age and lives for three seconds. The HUD panels and patron tags come down behind the closing card (impeccable flagged them as occluded text).
- D36 (post v1) The primitive bodies still read as amateur next to the finished room, so all three characters now use Quaternius "Ultimate Modular Men/Women" glTF models (CC0, 11 outfits, about 33 MB under `web/public/models/quaternius/` with the licence beside them). This supersedes the "no asset files" rule from D35: CC0 packs are allowed when their licence ships with them. The rig's behaviours are unchanged; `PackFigure` drives the skeleton's bones from the same pose driver, with the lessons in `docs/character-design.md` section 14 (restore the mixer's base before applying offsets, sanitised bone names, the rig's left is the skeleton's `.R`, props re-oriented to figure space, a Suspense boundary per figure so a loading model never tears down the drei `Html` roots). Verified by screenshot: seated patrons through a night, the bartender's rest, pour, serve, drink and slump, the inspector reading and alarmed, the closing screen, reduced motion; typecheck, 40 tests and impeccable (live, inspector view, closing screen) clean.
- D37 (2026-11-02) Mainline has fixed the redrive bug (not in `1.0.54`). On such a build the fourth receive returns nothing and the order is already in the DLQ, so D28's receive-4 step never runs and the patron would sit forever. The game now peeks the walkouts queue every 2 seconds (`ReceiveMessage` with `VisibilityTimeout: 0`, which `1.0.54` honours, so the queue stays the record of the night), walks out any seated patron whose order appears there, and skips entries it wrote itself or that belong to an earlier night (those are deleted so the queue stays readable in one receive). `walkoutsDepth` counts visible plus in-flight so a peek never changes it; startup drains the walkouts queue along with the orders queue. When a redriven order is seen, fidelity item 5 reports `matches`. Tested by putting an order on the walkouts queue by hand, the way a redrive would (`game.test.ts`).
- D38 (2026-11-02) Gameplay rewritten after a playtest: "I should be able to move with left and right, get their order and serve them." The old loop (Space receives whichever message FIFO hands over, Enter makes the bartender walk there by himself) gave the player no choice and left the 3D bar as scenery. Now the bartender stands at one stool and Left/Right walk him in discrete steps; the back office pulls orders off the queue itself (one ReceiveMessage every half second, rail plus hand capped at two, the SQS consumer rule) and lays each ticket on the bar in front of its patron with the visibility ring; Space picks up the ticket in front of you, Enter serves or settles the patron in front of you. A ticket not picked up before the timeout goes cold and returns with the next receive count, so the redelivery lesson is something the player caused. The SQS calls, the fidelity report and the AWS layer are unchanged. Protocol version 2: `move`, `pickUp`, `act` replace `takeOrder` and `serve`; snapshots carry `rail`, `bartender.stand` and `bartender.walking`; tickets carry `seat` and `orderNo`. Fan-out free rounds now carry the game's own night nonce because the intake discards orders stamped with another night (leftovers in flight at startup). Booth autopilot and the tests drive the new verbs; 38 server tests pass against 1.0.54.
- D39 (2026-11-09) Re-verified against emulator `1.0.265`. Three canaries flipped: redrive is now applied (fidelity 5), `ChangeMessageVisibility` and `PurgeQueue` work, and the EventBridge rule no longer delivers to its standard SQS target (happy hour's `fallback-fanout` path found nothing). Rather than pin the game to one build, it now observes each behaviour at runtime and records it: `Observations` in the protocol (`redriveApplied`, `visibilityReturn`, `purgeQueue`, `ruleDelivered`, each null until exercised), fidelity items 5, 7 and 10 report the observed verdict or `unverified`, the closing screen names how the queue was cleared (`drainedBy`). Behaviour changes: a refused or dropped drink is handed back with `ChangeMessageVisibility 0` and returns at once where the build honours it; startup and closing clear the orders queue with `PurgeQueue` first and fall back to receive-and-delete; when the rule delivers nothing within 400 ms the back office sends the free round per seated patron itself (`path: "direct"`). New finding: a presigned S3 GET fails with 403 `SignatureDoesNotMatch` when the request carries an `Origin` header (`X-Amz-SignedHeaders=host`; `X-Foo`, `Referer` and `Accept` pass), so the same-origin receipt proxy stays for a new reason; `OPTIONS` is still 501. Tests record either outcome and assert the two consistent ones; 38 pass on 1.0.265.
- D32 (milestone 4) The emulator's S3 sends no CORS headers: `PutBucketCors` stores the rules, but a GET with `Origin` carries no `Access-Control-Allow-Origin` and `OPTIONS` returns 501. The polaroid click therefore goes through the back office (`/receipt?key=`, proxied by Vite so it is same-origin); the page never holds a credential or the CA, which was the design intent anyway. The presigned URL is still generated and returned in a header so the behaviour-8 claim stays honest.
- D33 (milestone 4) Night length is `PUB_NIGHT_SECONDS` (default 240); the closing routine runs once at the end: drain by receive-and-delete, settle every open tab, read the walkouts queue depth and count S3 receipts, score = till - breakages + 20 if nobody walked out. The fidelity report is built from the night's own counters plus the test verdicts, and names the build.
- D31 (milestone 3) The tab's idempotency key is the SQS `MessageId`, not the receipt handle. The forget-to-delete test showed a redelivery arrives with a NEW receipt handle (on AWS too), so a handle-keyed condition would have double-charged. Charged ids are kept in a string set so an old order returning late is also refused. This is the first time a chaos mechanic changed the design rather than confirming it.
- D30 (milestone 2) `ChangeMessageVisibility` is `NotImplemented`, so a refused wrong drink (milestone 3) waits out the 8-second timeout rather than being returned early; the ring simply runs down. Startup drains stale orders by receive-and-delete because `PurgeQueue` is also not implemented.
