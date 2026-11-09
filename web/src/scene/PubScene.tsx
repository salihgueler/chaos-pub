import { useCallback } from "react";
import { Canvas } from "@react-three/fiber";
import { Html, SoftShadows } from "@react-three/drei";
import type { AlarmState, ClientMessage, PatronState } from "@chaos-pub/shared";
import { Room } from "./Room";
import { Bar } from "./Bar";
import { Pendant } from "./Pendant";
import { Stools } from "./Stools";
import { Patron } from "./Patron";
import { Bartender } from "./Bartender";
import { Ticket } from "./Ticket";
import { Spills } from "./Spills";
import { DrunkCamera } from "./DrunkCamera";
import { Chalkboards } from "./Chalkboards";
import { PolaroidWall } from "./PolaroidWall";
import { Inspector, WallLamps } from "./Inspector";
import { ROOM } from "./theme";
import { seatPosition } from "./layout";
import { usePub } from "../store";
import { SceneProbe } from "../dev/SceneProbe";

const PARAMS = new URLSearchParams(window.location.search);
const DEBUG_TOPDOWN = PARAMS.has("topdown");
/** `?corner` frames the inspector's corner from the bar, for checking the alarm poses. */
const DEBUG_CORNER = PARAMS.has("corner");
/** `?inspector=ALARM` (or OK, INSUFFICIENT_DATA) forces the inspector's pose; the real alarm takes four walkouts. */
const FORCED_ALARM = PARAMS.get("inspector");
const ALARM_STATES: readonly AlarmState[] = ["OK", "ALARM", "INSUFFICIENT_DATA", "UNKNOWN"];
const forcedAlarm: AlarmState | null = ALARM_STATES.find((s) => s === FORCED_ALARM) ?? null;
/** `?close&stool=N` frames one stool from inside the horseshoe, for checking a character up close. */
const DEBUG_CLOSE = PARAMS.has("close");
const DEBUG_PROBE = PARAMS.has("probe");
/** `?behind`: camera behind the bartender's left shoulder, looking at the taps. */
const DEBUG_BEHIND = PARAMS.has("behind");
/** `?front`: camera over the bar in front of the bartender, looking back at him. */
const DEBUG_FRONT = PARAMS.has("front");
const CLOSE_STOOL = Number.parseInt(PARAMS.get("stool") ?? "3", 10);
const closeAt = seatPosition(Number.isFinite(CLOSE_STOOL) ? CLOSE_STOOL : 3);
// Stand inside the horseshoe on the line from the centre to the stool, 1.7 m back from it.
// `&side=M` slides the camera M metres along the bar's tangent, for a stool the bartender stands in front of.
const closeLen = Math.hypot(closeAt[0], closeAt[2]);
const CLOSE_SIDE = Number.parseFloat(PARAMS.get("side") ?? "0");
const closeSide = Number.isFinite(CLOSE_SIDE) ? CLOSE_SIDE : 0;
const closeFrom: readonly [number, number, number] = [
  (closeAt[0] / closeLen) * (closeLen - 1.7) + (-closeAt[2] / closeLen) * closeSide,
  0,
  (closeAt[2] / closeLen) * (closeLen - 1.7) + (closeAt[0] / closeLen) * closeSide,
];

interface Props {
  readonly send: (message: ClientMessage) => void;
}

/**
 * Fixed camera (D8, D23): behind and above the bartender's shoulder inside the
 * horseshoe, looking out over the bar at the stools. No orbit, no zoom.
 */
export function PubScene({ send }: Props): React.JSX.Element {
  const snapshot = usePub((s) => s.snapshot);

  // Clicking a patron holding a bill: walk over and settle (PRD 6.4, D38). Otherwise walk to their stool.
  const stand = snapshot?.bartender.stand ?? 2;
  const onPatronClick = useCallback(
    (p: PatronState): void => {
      if (p.wantsToPay) send({ type: "settle", patronId: p.id });
      else if (p.seat !== stand) send({ type: "move", dir: p.seat > stand ? 1 : -1 });
    },
    [send, stand],
  );

  return (
    <Canvas
      shadows
      dpr={[1, 2]}
      gl={{ antialias: true, toneMappingExposure: 0.95 }}
      camera={
        DEBUG_TOPDOWN
          ? { position: [0, 3.3, 0.01], fov: 100, near: 0.1, far: 40 }
          : DEBUG_CORNER
            ? { position: [0.4, 1.7, 0.8], fov: 45, near: 0.1, far: 40 }
            : DEBUG_CLOSE
              ? { position: [closeFrom[0], 1.6, closeFrom[2]], fov: 45, near: 0.1, far: 40 }
              : DEBUG_BEHIND
                ? { position: [0.3, 1.75, -0.1], fov: 50, near: 0.1, far: 40 }
                : DEBUG_FRONT
                  ? { position: [-0.25, 1.8, -2.2], fov: 60, near: 0.1, far: 40 }
              : { position: [...ROOM.camera.position], fov: ROOM.camera.fov, near: 0.1, far: 40 }
      }
      onCreated={({ camera }) =>
        DEBUG_TOPDOWN ? camera.lookAt(0, 0, 0) : DEBUG_CORNER ? camera.lookAt(2.3, 1.2, 1.9) : DEBUG_CLOSE ? camera.lookAt(closeAt[0], 1.3, closeAt[2]) : DEBUG_BEHIND ? camera.lookAt(-0.5, 1.1, -2.3) : DEBUG_FRONT ? camera.lookAt(-0.42, 1.25, -1.25) : camera.lookAt(...ROOM.camera.lookAt)
      }
      style={{ position: "absolute", inset: 0, background: "#120c08" }}
    >
      {/* Workaround, drei 10.7.9 with React 19.3: the FIRST <Html> mounted in a Canvas never commits
          its React root (reproduced in src/dev/HtmlProbe.tsx with no store involved), so an empty one
          goes first. Remove when a drei upgrade makes the probe show every element. */}
      <Html style={{ display: "none" }}>
        <span aria-hidden="true" />
      </Html>
      {/* Low cool fill from the ceiling; the two pendants are the warm key lights. */}
      <hemisphereLight args={["#5f7d84", "#120b07", 0.32]} />
      <ambientLight intensity={0.12} color="#ffd9b0" />
      {/* Warm fill from the two right-wall lamps. */}
      <pointLight position={[2.85, 2.15, -1.5]} color="#f0a070" intensity={3} distance={7} decay={2} />
      <pointLight position={[2.85, 2.15, 0.8]} color="#f0a070" intensity={2.5} distance={7} decay={2} />
      {/* Back-bar glow so the bottles and mirror read against the wall. */}
      <pointLight position={[0, 1.5, -3.2]} color="#ffc98a" intensity={2.2} distance={4} decay={2} />
      {/* Soft fill from over the bar centre so the patrons' faces are lit from the front, not only from above. */}
      <pointLight position={[0, 2.0, -0.6]} color="#ffd9b0" intensity={2.4} distance={5} decay={2} />
      <SoftShadows size={18} samples={12} focus={0.6} />
      {DEBUG_PROBE && <SceneProbe />}
      <Room />
      <Bar />
      <Stools />
      <Pendant />
      {!DEBUG_TOPDOWN && !DEBUG_CORNER && !DEBUG_CLOSE && !DEBUG_BEHIND && !DEBUG_FRONT && <DrunkCamera />}
      {snapshot && <Bartender state={snapshot.bartender} />}
      {snapshot && <Spills spills={snapshot.spills} />}
      <Chalkboards />
      <WallLamps />
      <PolaroidWall frames={snapshot?.wall ?? []} />
      {snapshot && <Inspector alarm={forcedAlarm ?? snapshot.cloudwatch.alarm} reason={snapshot.cloudwatch.alarmReason} />}
      {snapshot?.patrons.map((p) => <Patron key={p.id} patron={p} onClick={onPatronClick} quiet={snapshot.closing !== null} front={p.seat === stand && snapshot.closing === null} />)}
      {/* Tickets lie on the bar in front of the patron who ordered; the one in hand rides at the bartender's stand. */}
      {snapshot && snapshot.closing === null && snapshot.rail.map((k) => <Ticket key={k.orderId} ticket={k} patronName={snapshot.patrons.find((p) => p.id === k.patronId)?.name ?? "?"} />)}
      {snapshot?.ticket && snapshot.closing === null && <Ticket ticket={snapshot.ticket} patronName={snapshot.patrons.find((p) => p.id === snapshot.ticket?.patronId)?.name ?? "?"} inHand stand={stand} />}
    </Canvas>
  );
}
