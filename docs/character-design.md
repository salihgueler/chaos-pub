# Chaos Pub character design

Status: all nine steps of section 12 are built, and the bodies have since moved from the primitive rig of sections 3 and 4 to Quaternius "Ultimate Modular Men/Women" glTF models (CC0, section 14). The behaviours below (moods, drinking, gaze, reactions, bartender tiers, inspector states) are unchanged; what carries them is now a skinned skeleton. Covers patrons, the bartender and the health inspector. Scene, lighting and HUD are out of scope (see the polish commit `4631bbf`).

Where the build differs from this document:

- Sections 3, 4, 5 (the primitive rig, the face kit, the archetype props) describe the first build. The archetype table still drives skin, hair and coat colours as material tints; faces are the models' own and no longer change with mood, so the posture, the arms and the head carry it (section 14).

- The bartender stands on a 12 cm duckboard. The rig at 1.76 m put his shoulders level with the 1.1 m bar top; on the duckboard the hands rest on the bar the way a real bartender's do. His taps spot moved from x -0.95 to the left tap (x -0.42) so the tap handle is in reach and he does not block the middle stool.
- The protocol gained `look`, `holding`, `servedAt` and `lastEvent` (section 7 named `look` and `lastEvent`). `holding` and `servedAt` drive the glass on the bar and the first sip. `lastEvent` carries its age in seconds and is present only for its first three seconds, so a reconnect never replays an old beat and the client needs no clock of its own.
- Reactions are typed per patron rather than per event (section 6.5 described them per event): `flinch`, `laugh`, `wrongDrink`, `stare`, `gasp`, `leanBack`, `shrug`. The server decides who gets which: everyone flinches at a drop and the patron nearest the bartender laughs; a slump gets a stare from everyone and a gasp from two chosen with the night's seeded RNG; the nearest leans back from a waking bartender; the recipient of a refused drink holds it out; the recipient of a forgotten order shrugs.
- Arm poses are solved numerically for the rig's arm lengths (shoulder pitch, shoulder roll, elbow bend), not hand-tuned.
- Sips come every 14 to 30 s from a deterministic per-figure timer, and each takes a third of the glass, as written.
- The inspector's hat sits on the briefcase, since there is no bar beside the door stool. The state text under the name tag is gone; the pose carries it and the tag turns red on ALARM.
- Two dev-only URL parameters exist for checking poses without playing a whole night: `?corner` frames the inspector's corner, and `?inspector=ALARM` (or `OK`, `INSUFFICIENT_DATA`) forces the alarm state on the client only. `PUB_OFFER_SECONDS` on the server speeds up the offers for the drunk tiers.
- Verified in screenshots: sober, drunk (towel at the elbow, head tilt), the wasted slump, serving, the inspector reading and standing with the clipboard, the drop flinch and laugh, the forgotten-order shrug, the women's outfits up close, reduced motion. Built but not captured: the tipsy tier on its own, the wrong-drink hold-out, the slump stare and gasp, lean-back, waking hand-to-forehead, the page turn and the head shake. Section 14.4 has the list for the model pack.

## 1. Why the current people look wrong

The screenshot after the room polish shows the gap. The room now has grain, trim, a mirror and two lamps; the people are still a capsule and a sphere.

- **Scale.** A seated patron's head top sits at 2.1 m. A real person on a 0.76 m stool has their head top near 1.55 m. The patrons are 35% too tall, so they tower over the bar, hide the menu board, and crowd the pendants.
- **No faces.** Five identical skin spheres read as mannequins. The game's humour (patience running out, the drunk bartender, the inspector) has nowhere to land.
- **No arms.** Nobody holds a glass, nobody leans on the bar, nobody waves for the bill. Every state is told through a DOM bubble instead of the body.
- **Same silhouette.** Eight coat colours and three hats are the only difference. Nell and Gordon are the same shape in different paint.
- **Bartender reads as a column.** Black cylinder, white capsule, sphere. From behind, no shoulders, no neck, no hair, no hands.

The PRD said "no faces, capsule bodies 1.1 m tall". That was a day-one scope rule, written before anything was on screen. This design keeps the low-poly, flat-colour, no-asset rule (every part stays a three.js primitive built in code, so Sol or anyone else can swap in modelled parts later) and replaces the mannequins with people.

## 2. Design principles

1. **Readable from the fixed camera at 4 to 6 m.** The camera never moves. Every feature has to be visible at the size a patron head occupies on screen: about 70 px across at 1440 px wide. Features smaller than 6 px on screen are cut.
2. **Posture carries the state; the face carries the mood.** The body says what the patron is doing (waiting, drinking, paying, leaving); the face says how they feel about it.
3. **Primitives only.** Sphere, capsule, cylinder, box, torus, cone, lathe. No GLTF, no textures, no sprites. Procedural variation comes from parameters, not assets.
4. **Keep the existing protocol.** `PatronState` already has `coat`, `hat`, `mood`, `wantsToPay`, `drinks`, `bubble`. The design uses those plus two new fields (section 7). Nothing in the server simulation changes.
5. **Performance.** Twelve patrons a night, five seated at once, plus bartender and inspector. Budget: under 60 meshes per character, no per-frame allocations, all animation in one `useFrame` per character.

## 3. Proportions (shared rig)

Units in metres. Heights are from the floor for a standing figure; seated figures sit on a 0.76 m cushion.

| Part | Size | Notes |
|---|---|---|
| Total standing height | 1.62 to 1.78 | per patron, from a seeded range |
| Head | sphere r 0.11, scaled y 1.12 | slightly egg-shaped; a perfect sphere reads as a ball |
| Neck | cylinder r 0.035, h 0.06 | the missing piece that makes a head look attached |
| Torso | capsule r 0.16 to 0.19, length 0.42 | shoulder width is the main body-shape variable |
| Shoulders | two spheres r 0.055 at torso top, x plus or minus 0.17 | gives the silhouette a top edge |
| Upper arm | capsule r 0.04, length 0.26 | pivot at the shoulder sphere |
| Forearm | capsule r 0.035, length 0.24 | pivot at the elbow |
| Hand | sphere r 0.045 | skin colour; holds the glass |
| Hips and thighs (seated) | box 0.34 x 0.14 x 0.3 plus two capsules r 0.07 forward | only the parts visible above and beside the bar |
| Shins (seated) | two cylinders r 0.05, h 0.4, resting on the foot ring | visible between stool legs |
| Feet | two boxes 0.1 x 0.05 x 0.22 | dark shoe colour |

Seated head top lands at 0.76 + 0.3 (hips) + 0.42 (torso) + 0.06 + 0.22 = about 1.56 m, matching a real person. Standing patrons (leaving) use the same parts with legs extended.

Head height above the bar top (1.1 m): about 0.46 m, which is a head and shoulders. That is the classic "regular at the bar" framing and it also clears the menu board at y 2.24.

## 4. Faces

Everything is on the front hemisphere of the head sphere, pushed 0.002 m out so it does not z-fight.

- **Eyes:** two spheres r 0.016, white `#f4efe6`, at x plus or minus 0.038, y plus 0.01, z plus 0.095. Pupil: sphere r 0.009, `#1a1210`, offset forward 0.01 and toward the thing they look at (section 6.4).
- **Brows:** two boxes 0.045 x 0.008 x 0.006, hair colour, 0.03 above the eyes. Rotation on z is the mood dial (section 6.1): flat for waiting, raised outer end for content, inner ends down for impatient.
- **Mouth:** a torus segment r 0.025, tube 0.005, `#7a3b32`, arc 0.9 rad. Rotated 180 degrees for a frown. Open mouth (laughing at the drunk bartender, shouting an order) swaps to a sphere r 0.014 scaled y 0.7, `#3a1a14`.
- **Nose:** one small sphere r 0.014 on the midline, skin colour darkened 10%. It is the cheapest thing that makes a sphere a head.
- **Ears:** two spheres r 0.02, skin colour, at x plus or minus 0.105. Hats sit over them.
- **Cheeks (bartender only, section 8):** two flat discs that go pink with BAC.

Skin tones: six values, assigned by a seeded index, used for head, neck and hands: `#f1d2b6`, `#e0b48f`, `#c48d63`, `#a66a42`, `#7f4b2d`, `#5a3420`.

Hair: a hemisphere (sphere with `phiLength` pi) r 0.115 sitting on the head, hair colour, scaled to one of four shapes: close crop (y 0.6), side part (rotated 0.2 rad on z, y 0.8), bob (y 1.0, extended down to the jaw at the back), tied back (crop plus a sphere r 0.04 at the back). Hair colours: `#1a1210`, `#3b2a1e`, `#6b4a2a`, `#a8743a`, `#b9b1a6` (grey), `#e8e2d2` (white). Patrons with a hat still get hair under the brim.

Glasses for two of the fourteen named patrons (Len, Florence): two torus rings r 0.028, tube 0.003, `#2b2520`, joined by a box bridge.

## 5. Patron archetypes

The roster has fourteen names. Each gets a fixed look so a regular stays recognisable across nights, and the design doubles as the seeded fallback for any name added later. Coat colours are the existing `COATS` array; the design assigns them deliberately instead of at random.

| Name | Age read | Build (torso r, height) | Skin | Hair | Hat | Coat / top | Favourite | Signature detail |
|---|---|---|---|---|---|---|---|---|
| Maggie | 60s | 0.17, 1.64 | `#f1d2b6` | grey bob | none | `#8a3b4a` cardigan | wine | pearl necklace: 7 spheres r 0.008 |
| Des | 50s | 0.19, 1.72 | `#e0b48f` | grey crop | flatcap `#3a2f26` | `#7a4b2a` donkey jacket | beer | roll of newspaper in the free hand (box 0.04 x 0.04 x 0.2) |
| Priya | 30s | 0.16, 1.66 | `#c48d63` | tied back black | none | `#2f4a6b` blazer | wine | gold hoop earrings: two tori r 0.015 |
| Len | 70s | 0.17, 1.68 | `#f1d2b6` | white side part | flatcap `#5a4a3a` | `#5c6b3a` tweed | beer | glasses; walking stick leaning on the bar (cylinder 0.9 m, hooked top torus) |
| Ade | 40s | 0.19, 1.78 | `#7f4b2d` | black crop | none | `#3f3f5c` zip jacket | cola | watch: box 0.03 x 0.01 on the left wrist, brass |
| Florence | 80s | 0.16, 1.62 | `#f1d2b6` | white bob | none | `#6b4a7a` coat with a brooch (sphere r 0.012, brass) | wine | glasses; handbag on the bar (box 0.18 x 0.12 x 0.06, `#3a1a14`) |
| Tariq | 20s | 0.17, 1.74 | `#a66a42` | black crop | beanie `#6b2a3a` | `#4a6b63` hoodie | cola | headphones round the neck: torus r 0.1 |
| Bea | 30s | 0.17, 1.68 | `#e0b48f` | auburn `#a8743a` bob | none | `#a0763a` leather jacket | beer | one sleeve pushed up (forearm skin colour on the right) |
| Gordon | 60s | 0.19, 1.70 | `#f1d2b6` | bald with grey sides | none | `#7a4b2a` jumper | beer | red nose (nose sphere `#c46a5a`), the pub bore |
| Ivy | 20s | 0.16, 1.64 | `#c48d63` | black bob | beanie `#2f4a2e` | `#8a3b4a` jacket | wine | phone in the free hand (box 0.07 x 0.14 x 0.008, `#111`) |
| Kwame | 40s | 0.19, 1.76 | `#5a3420` | black crop | flatcap `#2b2520` | `#5c6b3a` overcoat | beer | scarf: torus r 0.12 in `#b8413a` |
| Sheila | 50s | 0.18, 1.66 | `#e0b48f` | `#6b4a2a` tied back | none | `#2f4a6b` fleece | cola | lanyard: thin box 0.01 x 0.3 with a card, she came from work |
| Ronnie | 30s | 0.18, 1.72 | `#a66a42` | `#3b2a1e` side part | none | `#3f3f5c` waistcoat over white | wine | sleeve garters: two tori on the upper arms, brass |
| Nell | 20s | 0.16, 1.62 | `#f1d2b6` | `#a8743a` tied back | beanie `#3a2f26` | `#4a6b63` denim | beer | freckles: six dots r 0.004 across the nose |

Favourite drink is already chosen by the server; the table shows what the design expects so the signature props match (Des has beer in hand most of the night, Ivy has wine).

The seeded fallback for an unknown name: pick torso r from {0.16, 0.17, 0.18, 0.19}, height from 1.62 to 1.78, skin from the six tones, hair shape from the four, hair colour from the six, one of the three hats, the server's coat colour, no signature prop.

## 6. States and animation

All animation is driven in a single `useFrame` per patron with spring-style lerps (`current += (target - current) * min(1, dt * k)`), so a state change always eases and nothing pops. Under reduced motion, poses still change (they carry information) but idle motion and breathing stop.

### 6.1 Mood (face plus posture)

| `mood` | Posture | Brows | Mouth | Extra |
|---|---|---|---|---|
| `waiting` | upright, hands on the bar, weight shifting 2 cm side to side every 3 s | flat | small smile | looks at the bartender |
| `content` | leaning 12 degrees onto the forearms, glass in hand, elbow on the bar | outer ends up | smile | looks at the glass, then around the room |
| `impatient` | upright, arms crossed (upper arms down, forearms across the chest), head tilted 6 degrees | inner ends down | frown | taps a finger: the hand sphere bobs 1 cm at 2 Hz; looks hard at the bartender |
| `leaving` | standing beside the stool, body turned 40 degrees toward the door (+z), one arm raised in a half wave if the tab is paid | flat | neutral | walks out over 2 s along a straight line to the door and fades the name tag |

### 6.2 Drinking

`drinks` increments when a drink is served. On the increment: the glass appears in the right hand, the arm lifts over 0.4 s so the glass meets the mouth, holds 0.6 s, lowers. After that the glass rests on the bar in front of the patron (a glass mesh at the beer-mat position) and the hand returns to it every 20 to 40 s for a sip. Glass level drops by a third per sip; an empty glass is pushed 5 cm toward the bartender.

Glass shapes per drink: pint (cylinder r 0.04 top, 0.035 bottom, h 0.15, amber `#d9a23a` liquid, 1 cm cream head), wine (lathe: bowl r 0.045, stem r 0.005, foot r 0.03, `#7a1f2e` liquid), cola (bottle: cylinder r 0.03 h 0.14 plus neck r 0.012 h 0.05, `#3a2418` liquid, label box in red), water (tumbler r 0.035, h 0.1, `#bcd8e6` at 50% opacity). All glass is `meshPhysicalMaterial` with transmission 0.6 and roughness 0.05 so the pendants show through.

### 6.3 Ordering and paying

- **Bubble up (an order is placed):** the free hand lifts to shoulder height for 0.5 s, palm out, index finger implied by a slightly longer hand capsule. The DOM bubble stays as the precise channel; the hand says "over here".
- **Bubble turns red (patience gone):** mood becomes `impatient` on the server already; the design adds a double tap of the glass on the bar (two 1 cm hops, 0.15 s apart) with the `clink` sound.
- **`wantsToPay`:** the right hand holds a small card (box 0.055 x 0.035 x 0.002, `#1a4a7a`) up at eye level and the head turns to follow the bartender. The gold bill bubble stays.
- **Settled:** a nod (head pitch 10 degrees down and back over 0.5 s), then `leaving`.

### 6.4 Gaze

Each patron has a look target that the head yaws toward (max 40 degrees) and the pupils offset toward (max 0.008). Targets by priority: the bartender while `waiting` or `impatient`; the own glass for the first 2 s after a sip; the ticket on the bar if it is theirs; otherwise a slow wander between the mirror, the neighbour and the pendant, changing every 4 to 7 s with a seeded timer. This one feature does more for the scene than any other: five people who look at things are a crowd, five who stare ahead are furniture.

### 6.5 Reactions to the bartender's chaos

These are reactions in the existing event stream (`dropped`, `wrongDrink`, `slump`, `wake`, `forgot`), seen from the patron side:

- `dropped`: every seated patron flinches (head back 5 degrees, shoulders up 1 cm) then the nearest one laughs (open mouth 1 s, body rocks 2 degrees).
- `wrongDrink`: the recipient holds the wrong glass out at arm's length, head tilted, brows asymmetric (one up, one down), for 1.5 s, then puts it down out of reach.
- `slump`: all patrons turn to look at the bartender; two random ones get open mouths; after 3 s they go back to `impatient` posture regardless of mood.
- `wake`: the patrons closest to the bartender lean back 5 degrees.
- `forgot` (tab protected): the recipient shrugs: both shoulders up 2 cm, hands turned palm up, 0.8 s.

## 7. Protocol additions

Two fields on `PatronState`, both derived on the server from state that already exists, so no simulation change:

```ts
readonly look: "bartender" | "glass" | "ticket" | "room"; // gaze target, section 6.4
readonly lastEvent: { readonly kind: PatronEventKind; readonly at: number } | null; // the last chaos reaction to play, section 6.5
```

`lastEvent.at` is pub time, so the client can ignore events older than 3 s after a reconnect.

Everything else (archetype lookup, seeded fallback, animation state) lives in the client. Archetypes are keyed by `name`; the server keeps sending `coat` and `hat`, and the client's archetype table overrides them for known names so the regulars stay consistent.

## 8. The bartender

Seen from behind and slightly above at 1.5 m. The back has to do the acting.

**Build.** Height 1.76, torso r 0.19 with the shoulders at plus or minus 0.19 (broader than any patron, so the silhouette is recognisable). White shirt `#ece4d6` with sleeves rolled to the elbow (forearms in skin colour `#c48d63`), black waistcoat `#141414` with a V at the back and a brass buckle box at the waist (0.03 x 0.02), black trousers, the towel over the left shoulder as now but hanging 0.3 m with a slight bend (two boxes at a 15 degree angle). Dark brown hair `#3b2a1e`, short at the back with a visible neck. Hands are the same spheres as patrons; a brass ring on the right hand (torus r 0.012).

**Arms do the work.** Actions map to arm poses:

| `action` | Pose |
|---|---|
| `idle` | hands resting on the inner bar edge, weight shifting every 3 s; towel swings 2 degrees |
| `pouring` | left hand on the tap handle (the handle rotates 30 degrees forward while pouring), right hand holding the glass under the spout at a 10 degree tilt; the glass fills over the pour time |
| `serving` | walks to the seat (existing lerp), right arm extended with the glass, sets it on the mat; a 0.3 s pause before the return |
| `drinking` | glass to mouth, head tipped back 15 degrees, 0.8 s; the glass empties; on `water`, a shake of the head afterward |

**BAC on the body.** Four readable tiers, driven by `band`:

- `sober`: as above.
- `tipsy`: cheeks (two discs r 0.025) fade to `#d98a7a`; shirt tail comes out at the back (a flat box 0.12 x 0.08 in shirt colour under the waistcoat hem); sway 0.04 rad.
- `drunk`: towel slides to the elbow; one waistcoat button undone (a box gap in the back V widens); the head lolls 8 degrees to one side between actions; sway 0.1 rad; pours take longer (already in the simulation).
- `wasted`: eyes half closed (lids: two boxes over the upper half of each eye in skin colour; visible when he turns), mouth open, the sway becomes a stagger (sway plus a 2 cm random step every 1.5 s); the `slump` pose puts the forehead on the bar top, arms spread, towel on the floor.

**Wake.** Head comes up first, then the body, over 1.2 s; a hand to the forehead for 0.5 s; the towel is picked up (a reach to the floor) before the next action.

**The one for yourself.** When an offer is accepted the patron who offered raises their glass; the bartender turns toward them, raises his, both glasses meet with the `clink`. The patron's mouth opens (a cheer) for 0.5 s.

## 9. The health inspector

Sits in the right corner on a stool by the door, in profile to the camera, so the design uses the side view.

**Build.** Height 1.70, torso r 0.17, grey suit `#5a6470` with a white shirt collar (a small white torus at the neck) and a navy tie (thin box 0.02 x 0.3, `#1a2a4a`). Skin `#f1d2b6`, grey side-part hair, round glasses (same as Len but thicker rim). A brown briefcase (box 0.4 x 0.3 x 0.1, `#6a3a1a`, brass clasp box) stands against the stool leg. A hat on the bar beside them (a flat cylinder r 0.12 h 0.08 plus a brim torus) says they are not drinking.

**Alarm state on the body.**

- `OK`: seated, legs crossed, reading a newspaper (box 0.4 x 0.3 x 0.004, `#e8e2d2`, folded with a crease box) held at chest height. Every 12 s the page turns (a 0.4 s flip of the top box). Looks at the paper. Face: neutral, brows flat.
- `INSUFFICIENT_DATA` / `UNKNOWN`: seated, newspaper down on the lap, looking at the bar, one brow up.
- `ALARM`: stands, newspaper replaced by a clipboard (box 0.22 x 0.3 x 0.01, `#8a5a2a`, with a white paper box and a clip torus), pen in the other hand (cylinder r 0.005 h 0.14), writing: the pen hand moves in a 1 cm oval at 1.5 Hz. Brows down, mouth a tight line (torus arc 0.3 rad, straight). Head turns to follow the bartender. Stays standing until the alarm returns to `OK`, then sits and shakes the head once.

A small "INSPECTOR" tag stays in the HUD style; the state text under it goes, since the pose now carries it.

## 10. Readability check from the camera

With the camera at (0.25, 1.85, 2.3) and the fov at 50 degrees:

| Feature | Distance | Size on screen at 1440 px | Verdict |
|---|---|---|---|
| Patron head | 4.3 to 4.8 m | about 70 px | eyes (10 px), brows (12 px), mouth (14 px) all read |
| Patron hands and glass | 4.0 m | glass about 40 px tall | drink type reads by colour and shape |
| Signature props (scarf, headphones, stick) | 4.3 m | 30 to 60 px | read; freckles (2.5 px) and earrings (8 px) are texture, not information, and that is fine |
| Bartender back | 1.5 to 3.5 m | 350 px tall | every BAC tier reads; the cheeks need a turned head, which `serving` gives every few seconds |
| Inspector | 3.0 m, at the right edge | about 260 px tall | sitting versus standing is unmistakable at a glance; the pen oval reads on a second look |

Nothing in the design depends on a feature under 6 px.

## 11. Mesh and performance budget

| Character | Meshes | Notes |
|---|---|---|
| Patron, base rig | 28 | head, neck, hair, 2 eyes, 2 pupils, 2 brows, mouth, nose, 2 ears, torso, 2 shoulders, 4 arm segments, 2 hands, hips, 2 thighs, 2 shins, 2 feet |
| Patron, hat and props | 1 to 9 | pearls are the most at 7 |
| Patron, glass | 2 to 3 | glass plus liquid plus head or label |
| Bartender | 36 | base rig plus towel (2), buckle, ring, cheeks (2), lids (2), shirt tail |
| Inspector | 34 | base rig plus glasses (3), tie, collar, briefcase (2), hat (2), paper or clipboard (3), pen |

Five seated patrons plus bartender and inspector: about 270 meshes, all standard or physical materials, no per-frame allocation. The current scene is about 180 meshes with the bottles, so the budget roughly doubles and stays small for three.js. Shared geometries: one `SphereGeometry` per radius, one capsule per torso size, reused across patrons via a module-level cache keyed by the argument tuple.

Shadows: heads, torsos and arms cast; faces, props and glasses do not.

## 12. Implementation order

Each step is testable on its own in the browser at `?seed=42`, and none changes the server.

1. **Rig and proportions.** Replace `Patron.tsx`'s capsule with the shared rig at the new scale, no face yet. This alone fixes the framing. Move the menu board back down to y 2.4 once heads clear it.
2. **Face kit.** `Face.tsx` with the mood dial, used by all three characters.
3. **Archetypes.** `archetypes.ts` with the table in section 5 and the seeded fallback; signature props.
4. **Arms, glasses, drinking.** Section 6.2 and 6.3.
5. **Gaze.** Section 6.4; the server gains `look`.
6. **Bartender rebuild.** Section 8, including BAC tiers; the existing sway, slump and camera tilt stay.
7. **Inspector rebuild.** Section 9.
8. **Chaos reactions.** Section 6.5; the server gains `lastEvent`.
9. **Reduced motion pass and impeccable run** (the HUD does not change, so expect 0 findings; the test is that nothing regressed).

Steps 1 to 3 are a day; 4 to 7 another day; 8 and 9 half a day.

## 13. What this does not do

- No skeletal animation, no inverse kinematics. Arm poses are hand-authored rotations per state with lerps between them. A glass meeting a mouth is tuned by eye, not solved.
- No lip sync or speech; the DOM bubbles stay the channel for what is said.
- No clothing physics; the towel and scarf are rigid parts that rotate.
- No crowd beyond the five stools. Patrons who arrive when the stools are full stay off-screen, as now.
- No new textures. Freckles, pearls and stitching are geometry or nothing.

## 14. The model pack (2026-10-30)

The primitive rig still read as amateur next to the finished room, so the bodies are now Quaternius "Ultimate Modular Men" and "Ultimate Modular Women" glTF characters, CC0, 11 outfits, about 33 MB under `web/public/models/quaternius/{men,women}/` with the licence text beside them. All share one 62-bone skeleton and an `Idle_Neutral` clip. The rig's types and behaviours stayed; only the body renderer changed.

### 14.1 Files

- `characters/outfits.ts`: name to outfit. Des wears the men's Worker (hard hat), Len the Farmer, Ade and Gordon Casual_2 (Gordon is bald by tinting the `Hair` material skin colour, since that material is the whole scalp), Tariq Casual_Hoodie, Kwame and Ronnie the Suit (the model's pistol node is dropped), Maggie and Ivy the women's Casual, Priya the women's Suit, Florence the Formal, Bea the Punk (its `Black` material is the crop top and `Pink` the sleeves, so Bea tints them dark and wine instead of coat and hair colour; the first pass tinted the top tan and she looked bare), Sheila the women's Worker (`Worker_Yellow` is both the hard hat and the body trim, so it is tinted, not hidden), Nell the Adventurer. Unknown names alternate between the two casual outfits by name hash. Each outfit lists material tints taken from the archetype (skin, hair, coat, hat), so the colour identity of section 5 survives. The bartender is the men's Suit tinted black with a white shirt; the inspector keeps his glasses as a prop.
- `characters/PackFigure.tsx`: loads an outfit with `useGLTF`, clones the skeleton per figure (`SkeletonUtils.clone`), applies the tints, scales the model to the archetype height and plays the idle clip. Every frame it drives the bones from the `poseDriver` output: head yaw, pitch and tilt on `Head`; lean and rock on `Abdomen`; seated legs (`UpperLeg` -85 degrees, `LowerLeg` +80 degrees); arm aims on `UpperArm` and `LowerArm`. Hand props, the glass and the towel are mounted on bones with `createPortal`.
- `characters/poseDriver.ts`: the per-frame pose state machine shared by all three characters (moods, sip phases, reactions, gaze), unchanged in behaviour.
- `Patron.tsx`, `Bartender.tsx`, `Inspector.tsx` compose `PackFigure`; `Figure.tsx`, `Face.tsx` and the prototype `PackPatron.tsx` are gone.

### 14.2 Things the skeleton taught us

- **Animation mixer plus manual bone offsets.** The mixer only rewrites a bone when its track value changes, and `Idle_Neutral`'s `Abdomen` track is constant, so a per-frame `quaternion.multiply(lean)` accumulated until the torso flipped out of view after a few seconds. `PackFigure` keeps a `clipBase` map for the bones it offsets (Head, Abdomen, the four leg bones): each frame it restores the base, runs `mixer.update`, saves the new base, then multiplies the offsets on top.
- **Bone names.** `GLTFLoader` sanitises node names, so `UpperArm.L` arrives as `UpperArmL`. A `findBone` helper strips the dots.
- **Sides.** The rig's "left" (side -1, at -x, the viewer's left when the figure faces the camera) is the skeleton's `.R` bone, because the model faces +z. So the rig's left arm drives `UpperArm.R`, the rig's right hand portal sits on `Wrist.L`, and the towel sits on `Shoulder.R`. The bartender therefore serves with the hand on the viewer's right, which is his anatomical left; nobody has minded.
- **Props stay upright.** A glass parented to a wrist tumbles with it. The hand and towel groups are re-oriented every frame to `wristWorldQ⁻¹ · rootQ`, so props keep the figure's up and the wrist only moves them.
- **Arm poses were retuned for real arm lengths.** With the elbow bent past 90 degrees, shoulder roll moves the elbow and the hand in opposite directions, so a glass only reaches the mouth with the elbow flared out: sip and drink poses are `shoulderX -0.75, shoulderZ -0.55, elbowX -2.5`. The impatient pose rests the elbows on the bar with the hands at chin height.
- **Loading and drei `Html`.** A model that has not loaded suspends its component. Without a boundary of its own that suspends the whole Canvas, which hides every sibling, tears down each drei `Html` root mid-render, and then throws `NotFoundError: removeChild` when the stale root unmounts (impeccable flags it as a script error). Each `PackFigure` is wrapped in its own `<Suspense fallback={null}>`, and all outfits are preloaded at module load.
- **Headless captures.** Under SwiftShader the R3F frame loop starts about 7 s after page load; screenshots taken earlier show the bind pose. The capture scripts wait 14 s.

### 14.3 Dev views

`?close&stool=N` frames one stool from 1.7 m (`&side=M` slides the camera M metres along the bar, for stool 1 where the bartender stands in the way), `?behind` looks over the bartender's shoulder, `?front` faces him from over the bar, `?bartender=pour|serve|drink|slump` forces his action with a beer in hand, `?probe` exposes the scene on `window.__pubScene` for scripted measurement. `?corner`, `?inspector=…` and `?topdown` are as before. All debug cameras switch the drunk camera off.

### 14.4 Verified in screenshots

Five men seated through a full night and the closing screen with two women; Gordon bald, Des in the hard hat, Tariq in the hoodie; glasses on the bar and in hand; the bartender at rest with the towel on the shoulder, pouring, serving across the bar, drinking, slumped; the inspector reading seated and standing with the clipboard and pen; name tags clearing the heads; reduced motion.

Second pass (seed 305 seats Bea, Florence, Ivy, Priya and Sheila first; `PUB_OFFER_SECONDS=4`):

- Women up close: Bea in the dark crop top with pink hair and choker (`characters-pack-bea.png`), Bea and Florence together, white hair and plum top (`characters-pack-bea-florence.png`), Sheila in the yellow hard hat and hi-vis vest (`characters-pack-sheila.png`), all five seated from the main camera (`characters-pack-women.png`). Ivy (green beanie, red top) and Priya (grey suit) read in the main frame and in the drunk-tier frames.
- Drunk tier at BAC 70 to 72, band `drunk` on the gauge: head tilt from behind (`characters-pack-bartender-drunk.png`), towel at the elbow from the front (`characters-pack-bartender-drunk-front.png`).
- Wasted tier at BAC 93 to 94: face down on the bar from behind and from the main camera, the patrons staring (`characters-pack-bartender-wasted.png`, `characters-pack-bartender-wasted-main.png`).
- Chaos reactions: the drop with Bea's laugh, arm raised (`characters-pack-reaction-crash.png`); the forgotten order with Priya's shrug (`characters-pack-reaction-forgot.png`).

Still not captured: the wrong-drink hold-out (a 10 percent roll per serve above sober; four runs of three to five minutes did not land it), the tipsy tier on its own, the walk in and out, the lean-back on waking, the gasps as a close-up.
