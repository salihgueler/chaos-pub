import { memo, useEffect, useRef, useState } from "react";
import { useFrame } from "@react-three/fiber";
import type { Group } from "three";
import { Html } from "@react-three/drei";
import type { AlarmState } from "@chaos-pub/shared";
import { PALETTE, ROOM } from "./theme";
import { Figure } from "./characters/Figure";
import { Face } from "./characters/Face";
import { geo, type ArmPose, type BodyPose } from "./characters/rig";
import { TAPS_POSITION } from "./layout";
import { usePub } from "../store";

const BUILD = { torsoR: 0.17, height: 1.7 } as const;
const SUIT = "#5a6470";
const SKIN = "#f1d2b6";
const HAIR = "#b9b1a6";
const PAPER = "#e8e2d2";

const READ: ArmPose = { shoulderX: -0.5, shoulderZ: 0.35, elbowX: -1.55 }; // both hands hold the paper at chest height
const LAP: ArmPose = { shoulderX: -0.45, shoulderZ: 0.15, elbowX: -0.1 }; // paper down on the lap
const CLIPBOARD: ArmPose = { shoulderX: -0.4, shoulderZ: 0.55, elbowX: -1.8 }; // left hand holds the clipboard
const PEN: ArmPose = { shoulderX: -0.55, shoulderZ: 0.7, elbowX: -1.7 }; // right hand writes on it

const POSITION: readonly [number, number] = [ROOM.width / 2 - 0.7, 1.9];
const FACING = -Math.PI / 2 - 0.4;

/**
 * PRD 6.8 and character design section 9: the health inspector by the door is the
 * CloudWatch alarm. OK reads the paper and turns a page every 12 s; INSUFFICIENT_DATA
 * puts the paper down and raises a brow; ALARM stands with a clipboard, pen moving,
 * eyes on the bartender, and sits again with one shake of the head when it clears.
 */
function InspectorInner({ alarm, reason }: { readonly alarm: AlarmState; readonly reason: string }): React.JSX.Element {
  const alarmed = alarm === "ALARM";
  const reading = alarm === "OK";
  const reducedMotion = usePub((s) => s.reducedMotion);
  const page = useRef<Group>(null);
  const pen = useRef<Group>(null);
  const flip = useRef({ nextAt: 12, t: -1 });
  const [shake, setShake] = useState(0);
  const wasAlarmed = useRef(false);

  // Clearing the alarm: sit, then shake the head once (a short yaw oscillation).
  useEffect(() => {
    if (wasAlarmed.current && !alarmed) setShake(1.2);
    wasAlarmed.current = alarmed;
  }, [alarmed]);

  // The bartender's spot, in this figure's local frame, for the ALARM stare.
  const dx = TAPS_POSITION[0] - POSITION[0];
  const dz = TAPS_POSITION[2] - POSITION[1];
  const lx = dx * Math.cos(FACING) - dz * Math.sin(FACING);
  const lz = dx * Math.sin(FACING) + dz * Math.cos(FACING);
  const yawToBartender = Math.atan2(lx, lz);

  useFrame(({ clock }, dt) => {
    // Page turn every 12 s while reading: the top sheet flips over 0.4 s.
    const f = flip.current;
    if (reading && !reducedMotion && page.current) {
      if (f.t < 0 && clock.elapsedTime >= f.nextAt) f.t = 0;
      if (f.t >= 0) {
        f.t += dt;
        const k = Math.min(1, f.t / 0.4);
        page.current.rotation.y = -Math.PI * k;
        if (k >= 1) {
          f.t = -1;
          f.nextAt = clock.elapsedTime + 12;
          page.current.rotation.y = 0;
        }
      }
    }
    // Writing: the pen hand draws a 1 cm oval at 1.5 Hz.
    if (alarmed && pen.current && !reducedMotion) {
      const a = clock.elapsedTime * Math.PI * 2 * 1.5;
      pen.current.position.set(Math.cos(a) * 0.01, 0, Math.sin(a) * 0.006);
    }
    if (shake > 0) setShake((s) => Math.max(0, s - dt));
  });

  const pose: BodyPose = {
    lean: alarmed ? 0.02 : reading ? 0.12 : 0.04,
    headTilt: 0,
    left: alarmed ? CLIPBOARD : reading ? READ : LAP,
    right: alarmed ? PEN : reading ? READ : LAP,
  };
  const gaze = alarmed
    ? { yaw: yawToBartender, pitch: 0.05 }
    : reading
      ? { yaw: 0.05, pitch: 0.55 }
      : shake > 0
        ? { yaw: Math.sin(shake * 14) * 0.3, pitch: 0.1 }
        : { yaw: yawToBartender * 0.6, pitch: 0.1 };

  return (
    <group position={[POSITION[0], 0, POSITION[1]]} rotation={[0, FACING, 0]}>
      {!alarmed && (
        <group>
          <mesh geometry={geo.cylinder(0.2, 0.2, 0.08, 20)} position={[0, 0.74, 0]}>
            <meshStandardMaterial color={PALETTE.cushion} roughness={0.9} />
          </mesh>
          <mesh geometry={geo.cylinder(0.035, 0.05, 0.7, 12)} position={[0, 0.36, 0]}>
            <meshStandardMaterial color={PALETTE.mahogany} roughness={0.55} />
          </mesh>
        </group>
      )}
      <Figure
        build={BUILD}
        standing={alarmed}
        pose={pose}
        coat={SUIT}
        skin={SKIN}
        hat="none"
        hatColor=""
        props={[]}
        still={reducedMotion}
        gaze={gaze}
        phase={4.1}
        leftHand={
          alarmed ? (
            // Clipboard: board, paper, clip.
            <group position={[0.04, 0.02, 0.06]} rotation={[-0.5, 0.2, 0]}>
              <mesh geometry={geo.box(0.22, 0.3, 0.01)}>
                <meshStandardMaterial color="#8a5a2a" roughness={0.8} />
              </mesh>
              <mesh geometry={geo.box(0.19, 0.26, 0.004)} position={[0, -0.01, 0.007]}>
                <meshStandardMaterial color={PAPER} roughness={0.95} />
              </mesh>
              <mesh geometry={geo.box(0.08, 0.025, 0.015)} position={[0, 0.14, 0.01]}>
                <meshStandardMaterial color="#cfd4d6" metalness={0.9} roughness={0.3} />
              </mesh>
            </group>
          ) : (
            // Newspaper: two leaves with a crease, the top one on a hinge for the page turn.
            <group position={[0.1, 0.02, 0.04]} rotation={[reading ? -0.75 : -1.5, 0, 0]}>
              <mesh geometry={geo.box(0.4, 0.3, 0.004)}>
                <meshStandardMaterial color={PAPER} roughness={0.95} />
              </mesh>
              <mesh geometry={geo.box(0.006, 0.3, 0.008)}>
                <meshStandardMaterial color="#c9c2b2" roughness={1} />
              </mesh>
              <group ref={page} position={[0, 0, 0.004]}>
                <mesh geometry={geo.box(0.2, 0.3, 0.003)} position={[0.1, 0, 0]}>
                  <meshStandardMaterial color={PAPER} roughness={0.95} />
                </mesh>
              </group>
              {/* Headline bars. */}
              {[-0.1, 0.1].map((x) => (
                <mesh key={x} geometry={geo.box(0.14, 0.02, 0.002)} position={[x, 0.1, 0.006]}>
                  <meshStandardMaterial color="#3a3530" roughness={1} />
                </mesh>
              ))}
            </group>
          )
        }
        rightHand={
          alarmed ? (
            <group ref={pen}>
              <mesh geometry={geo.cylinder(0.005, 0.004, 0.14, 8)} position={[0, 0.04, 0.03]} rotation={[0.6, 0, 0.3]}>
                <meshStandardMaterial color="#1a2a4a" roughness={0.4} />
              </mesh>
            </group>
          ) : undefined
        }
      >
        <Face
          skin={SKIN}
          hair="sidepart"
          hairColor={HAIR}
          expression={alarmed ? "tight" : "neutral"}
          brow={alarmed ? -0.3 : 0}
          browAsym={!alarmed && !reading ? 0.5 : 0}
          glasses
        />
      </Figure>
      {/* Collar, tie, briefcase against the stool leg with the hat on it. */}
      <group position={[0, alarmed ? 0.04 + 0.4 + 0.38 : 0.76 + 0.2, 0]}>
        <mesh geometry={geo.torus(0.045, 0.012)} position={[0, 0.54, 0.01]} rotation={[Math.PI / 2 + 0.1, 0, 0]}>
          <meshStandardMaterial color="#f4efe6" roughness={0.9} />
        </mesh>
        <mesh geometry={geo.box(0.03, 0.3, 0.006)} position={[0, 0.38, 0.17]} rotation={[0.05, 0, 0]}>
          <meshStandardMaterial color="#1a2a4a" roughness={0.9} />
        </mesh>
      </group>
      <group position={[0.34, 0, -0.05]} rotation={[0, 0.3, 0]}>
        <mesh geometry={geo.box(0.4, 0.3, 0.1)} position={[0, 0.15, 0]} castShadow>
          <meshStandardMaterial color="#6a3a1a" roughness={0.6} />
        </mesh>
        <mesh geometry={geo.box(0.05, 0.03, 0.02)} position={[0, 0.22, 0.055]}>
          <meshStandardMaterial color={PALETTE.brass} metalness={0.9} roughness={0.3} />
        </mesh>
        <mesh geometry={geo.cylinder(0.11, 0.12, 0.08, 20)} position={[0, 0.34, 0]}>
          <meshStandardMaterial color="#2a2a2e" roughness={0.9} />
        </mesh>
        <mesh geometry={geo.torus(0.14, 0.012)} position={[0, 0.305, 0]} rotation={[Math.PI / 2, 0, 0]}>
          <meshStandardMaterial color="#2a2a2e" roughness={0.9} />
        </mesh>
      </group>
      <Html position={[0, alarmed ? 2.05 : 1.95, 0]} center distanceFactor={6} style={{ pointerEvents: "none" }}>
        <div className={`tag inspector ${alarmed ? "inspector--alarm" : ""}`} title={reason}>
          <div className="tag__name">Inspector</div>
        </div>
      </Html>
    </group>
  );
}

export const Inspector = memo(InspectorInner);

/** Two small pink-and-amber lamps on the right wall (PRD section 3); the lights for them already exist in PubScene. */
export function WallLamps(): React.JSX.Element {
  const x = ROOM.width / 2 - 0.12;
  return (
    <group>
      {[-1.5, 0.8].map((z) => (
        <group key={z} position={[x, 2.2, z]} rotation={[0, -Math.PI / 2, 0]}>
          <mesh position={[0, 0, -0.08]}>
            <cylinderGeometry args={[0.02, 0.02, 0.16, 8]} />
            <meshStandardMaterial color={PALETTE.brass} metalness={0.9} roughness={0.3} />
          </mesh>
          <mesh rotation={[Math.PI, 0, 0]} position={[0, -0.02, 0]}>
            <coneGeometry args={[0.16, 0.18, 12, 1, true]} />
            <meshStandardMaterial color="#e8a8a0" emissive="#f0a070" emissiveIntensity={0.5} side={2} roughness={0.6} transparent opacity={0.9} />
          </mesh>
        </group>
      ))}
    </group>
  );
}
