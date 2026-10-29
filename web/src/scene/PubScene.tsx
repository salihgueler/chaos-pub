import { useCallback } from "react";
import { Canvas } from "@react-three/fiber";
import { Html } from "@react-three/drei";
import type { ClientMessage, PatronState } from "@chaos-pub/shared";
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
import { usePub } from "../store";

const DEBUG_TOPDOWN = new URLSearchParams(window.location.search).has("topdown");

interface Props {
  readonly send: (message: ClientMessage) => void;
}

/**
 * Fixed camera (D8, D23): behind and above the bartender's shoulder inside the
 * horseshoe, looking out over the bar at the stools. No orbit, no zoom.
 */
export function PubScene({ send }: Props): React.JSX.Element {
  const snapshot = usePub((s) => s.snapshot);

  // Clicking a patron: serve them if the ticket is theirs, settle if they hold a bill (PRD 6.4).
  const onPatronClick = useCallback(
    (p: PatronState): void => {
      if (p.wantsToPay) send({ type: "settle", patronId: p.id });
      else send({ type: "serve", patronId: p.id });
    },
    [send],
  );

  return (
    <Canvas
      shadows
      dpr={[1, 2]}
      camera={DEBUG_TOPDOWN ? { position: [0, 3.3, 0.01], fov: 100, near: 0.1, far: 40 } : { position: [...ROOM.camera.position], fov: ROOM.camera.fov, near: 0.1, far: 40 }}
      onCreated={({ camera }) => (DEBUG_TOPDOWN ? camera.lookAt(0, 0, 0) : camera.lookAt(...ROOM.camera.lookAt))}
      style={{ position: "absolute", inset: 0, background: "#120c08" }}
    >
      {/* Workaround, drei 10.7.9 with React 19.3: the FIRST <Html> mounted in a Canvas never commits
          its React root (reproduced in src/dev/HtmlProbe.tsx with no store involved), so an empty one
          goes first. Remove when a drei upgrade makes the probe show every element. */}
      <Html style={{ display: "none" }}>
        <span aria-hidden="true" />
      </Html>
      {/* Dim cool fill from the ceiling; the pendant is the warm key light. */}
      <hemisphereLight args={["#6d8a8f", "#1a110c", 0.55]} />
      {/* Soft warm fill from the two small right-wall lamps the PRD describes; geometry comes in milestone 4. */}
      <pointLight position={[2.9, 2.2, -1.5]} color="#f0a070" intensity={6} distance={8} decay={2} />
      <pointLight position={[2.9, 2.2, 0.8]} color="#f0a070" intensity={4} distance={8} decay={2} />
      <Room />
      <Bar />
      <Stools />
      <Pendant />
      {!DEBUG_TOPDOWN && <DrunkCamera />}
      {snapshot && <Bartender state={snapshot.bartender} />}
      {snapshot && <Spills spills={snapshot.spills} />}
      <Chalkboards />
      <WallLamps />
      <PolaroidWall frames={snapshot?.wall ?? []} />
      {snapshot && <Inspector alarm={snapshot.cloudwatch.alarm} reason={snapshot.cloudwatch.alarmReason} />}
      {snapshot?.patrons.map((p) => <Patron key={p.id} patron={p} onClick={onPatronClick} />)}
      {snapshot?.ticket && <Ticket ticket={snapshot.ticket} patronName={snapshot.patrons.find((p) => p.id === snapshot.ticket?.patronId)?.name ?? "?"} />}
    </Canvas>
  );
}
