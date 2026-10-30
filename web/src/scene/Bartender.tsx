import { useRef, useState } from "react";
import { useFrame } from "@react-three/fiber";
import { Group, Vector3 } from "three";
import type { BartenderState } from "@chaos-pub/shared";
import { servePosition, TAPS_POSITION } from "./layout";
import { usePub } from "../store";
import { Figure } from "./characters/Figure";
import { Face, type Expression } from "./characters/Face";
import { Glass } from "./characters/Glass";
import { geo, lerpAngle, lerpTo, type ArmPose, type BodyPose } from "./characters/rig";

const BUILD = { torsoR: 0.19, height: 1.76 } as const;
const SHIRT = "#ece4d6";
const VEST = "#141414";
const SKIN = "#c48d63";
const HAIR = "#3b2a1e";
const DUCKBOARD = 0.12;

const REST: ArmPose = { shoulderX: -0.25, shoulderZ: 0.1, elbowX: -1.95 }; // hands on the inner bar edge
const TAP_HAND: ArmPose = { shoulderX: -2.3, shoulderZ: 0.45, elbowX: -0.05 }; // left hand on the middle tap's handle
const UNDER_SPOUT: ArmPose = { shoulderX: -1.2, shoulderZ: 0.65, elbowX: -1.35 }; // right hand holds the glass under the spout
const SERVE: ArmPose = { shoulderX: -1.15, shoulderZ: 0.05, elbowX: -0.65 }; // right arm extended over the bar
const DRINK: ArmPose = { shoulderX: -2.15, shoulderZ: 0.6, elbowX: -1.3 }; // glass to the mouth
const SLUMP_ARM: ArmPose = { shoulderX: -1.5, shoulderZ: -0.6, elbowX: -0.3 }; // arms spread on the bar
const FOREHEAD: ArmPose = { shoulderX: -2.95, shoulderZ: 0.35, elbowX: -0.05 }; // hand to the forehead on waking

/**
 * The bartender on the shared rig (character design section 8). Seen from behind,
 * so the back does the acting: arms pose per action, BAC shows in the sway, the
 * towel, the shirt tail and the head loll; the slump folds the torso onto the bar.
 * Walking between the taps and the serving spot is a lerp of the whole group.
 */
export function Bartender({ state }: { readonly state: BartenderState }): React.JSX.Element {
  const group = useRef<Group>(null);
  const sway = useRef<Group>(null);
  const reducedMotion = usePub((s) => s.reducedMotion);
  const target = useRef(new Vector3(...TAPS_POSITION));
  const wake = useRef({ wasSlumped: false, until: 0 });
  const [waking, setWaking] = useState(false);

  useFrame(({ clock }, dt) => {
    const g = group.current;
    const b = sway.current;
    if (!g || !b) return;
    const [tx, , tz] = state.action === "serving" && state.targetSeat !== null ? servePosition(state.targetSeat) : TAPS_POSITION;
    target.current.set(tx, 0, tz);
    const speed = 6 - (state.bac / 100) * 3;
    g.position.lerp(target.current, Math.min(1, dt * speed));
    const dx = target.current.x - g.position.x;
    const dz = target.current.z - g.position.z;
    if (Math.hypot(dx, dz) > 0.02) g.rotation.y = lerpAngle(g.rotation.y, Math.atan2(dx, dz), dt, 8);
    else g.rotation.y = lerpAngle(g.rotation.y, Math.atan2(g.position.x, g.position.z), dt, 6); // face out over the bar
    // Sway grows with BAC; a stagger step above 85. Nothing under reduced motion.
    const t = clock.elapsedTime;
    const amount = reducedMotion ? 0 : (state.bac / 100) * 0.14;
    const stagger = !reducedMotion && state.bac >= 85 ? Math.sin(t * 4.1) * Math.max(0, Math.sin(t * 0.7)) * 0.02 : 0;
    b.rotation.z = lerpTo(b.rotation.z, Math.sin(t * 1.7) * amount, dt, 6);
    b.rotation.x = Math.sin(t * 1.1) * amount * 0.4;
    b.position.x = stagger;
    // Waking: a hand to the forehead for 1.2 s after the slump ends.
    if (wake.current.wasSlumped && !state.slumped) {
      wake.current.until = t + 1.2;
      setWaking(true);
    } else if (waking && t > wake.current.until) setWaking(false);
    wake.current.wasSlumped = state.slumped;
  });

  const band = state.band;
  const tier = band === "wasted" ? 3 : band === "drunk" ? 2 : band === "tipsy" ? 1 : 0;
  const pouring = state.action === "pouring";
  const serving = state.action === "serving";
  const drinking = state.action === "drinking";

  const rightArm: ArmPose = state.slumped ? SLUMP_ARM : waking ? FOREHEAD : drinking ? DRINK : serving ? SERVE : pouring ? UNDER_SPOUT : REST;
  const leftArm: ArmPose = state.slumped ? SLUMP_ARM : pouring ? TAP_HAND : REST;
  const pose: BodyPose = {
    lean: state.slumped ? 1.25 : 0.03,
    headTilt: tier >= 2 && !state.slumped ? 0.14 : 0,
    left: leftArm,
    right: rightArm,
  };
  const expression: Expression = state.slumped ? "open" : tier === 3 ? "open" : tier === 2 ? "smile" : state.action === "idle" ? "neutral" : "smile";

  return (
    <group ref={group} position={[...TAPS_POSITION]}>
      {/* Duckboard: the bartender stands 12 cm up so the shoulders clear the 1.1 m bar like a real one's do. */}
      <group ref={sway} position={[0, DUCKBOARD, 0]}>
        <Figure
          build={BUILD}
          standing
          pose={pose}
          coat={SHIRT}
          skin={SKIN}
          hat="none"
          hatColor=""
          props={[]}
          vest={VEST}
          rolledSleeves
          still={reducedMotion}
          towel={state.slumped ? "none" : tier >= 2 ? "elbow" : "shoulder"}
          shirtTail={tier >= 1}
          gaze={serving || pouring ? { yaw: 0, pitch: 0.3 } : "wander"}
          rightHand={
            state.holding && !drinking ? (
              <group position={[0, -0.02, 0.04]} rotation={[pouring ? -0.15 : 0, 0, 0]}>
                <Glass drink={state.holding} level={pouring ? Math.min(1, state.actionProgress) : 1} />
              </group>
            ) : state.holding && drinking ? (
              <group position={[0, -0.03, 0.03]} rotation={[0.15, 0, 0]}>
                <Glass drink={state.holding} level={Math.max(0, 1 - state.actionProgress)} />
              </group>
            ) : undefined
          }
          phase={2.3}
        >
          <Face skin={SKIN} hair="crop" hairColor={HAIR} expression={expression} brow={tier >= 2 ? 0.15 : 0} blush={tier >= 1 ? Math.min(1, tier / 2) : 0} lids={state.slumped ? 1 : tier === 3 ? 0.55 : 0} />
        </Figure>
        {/* The towel on the floor while slumped. */}
        {state.slumped && (
          <mesh geometry={geo.box(0.22, 0.02, 0.16)} position={[-0.35, 0.01, -0.1]} rotation={[0, 0.5, 0]}>
            <meshStandardMaterial color="#d9d2c0" roughness={1} />
          </mesh>
        )}
      </group>
    </group>
  );
}
