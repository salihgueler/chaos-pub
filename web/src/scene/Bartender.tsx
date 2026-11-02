import { useRef, useState, Suspense } from "react";
import { useFrame } from "@react-three/fiber";
import { Group, Vector3 } from "three";
import type { BartenderState } from "@chaos-pub/shared";
import { servePosition } from "./layout";
import { usePub } from "../store";
import { PackFigure } from "./characters/PackFigure";
import { BARTENDER_OUTFIT } from "./characters/outfits";
import { Glass } from "./characters/Glass";
import { geo, lerpAngle, lerpTo, type ArmPose, type BodyPose } from "./characters/rig";

const HEIGHT = 1.76;
/** The pack model's hands reach the 1.1 m bar top from a low step; the primitive rig needed 12 cm. */
const DUCKBOARD = 0.04;

/** Dev aid: `?bartender=pour|serve|drink|slump` holds the bartender in that action for pose tuning. */
const DEV_ACTION = new URLSearchParams(window.location.search).get("bartender");

const REST: ArmPose = { shoulderX: -0.25, shoulderZ: 0.1, elbowX: -1.95 }; // hands on the inner bar edge
const TAP_HAND: ArmPose = { shoulderX: -1.05, shoulderZ: 0.25, elbowX: -0.45 }; // left hand on the middle tap's handle
const UNDER_SPOUT: ArmPose = { shoulderX: -0.6, shoulderZ: 0.35, elbowX: -1.1 }; // right hand holds the glass under the spout
const SERVE: ArmPose = { shoulderX: -1.15, shoulderZ: 0.05, elbowX: -0.65 }; // right arm extended over the bar
const DRINK: ArmPose = { shoulderX: -0.75, shoulderZ: -0.55, elbowX: -2.5 }; // glass to the mouth: elbow flared out so the forearm crosses to the face
const SLUMP_ARM: ArmPose = { shoulderX: -1.5, shoulderZ: -0.6, elbowX: -0.3 }; // arms spread on the bar
const FOREHEAD: ArmPose = { shoulderX: -1.4, shoulderZ: 0.3, elbowX: -2.5 }; // hand to the forehead on waking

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
  const target = useRef(new Vector3(...servePosition(state.stand)));
  const wake = useRef({ wasSlumped: false, until: 0 });
  const [waking, setWaking] = useState(false);
  const [walking, setWalking] = useState(false);

  useFrame(({ clock }, dt) => {
    const g = group.current;
    const b = sway.current;
    if (!g || !b) return;
    // D38: the bartender stands in front of one stool and walks when Left or Right changes it.
    const [tx, , tz] = servePosition(state.stand);
    target.current.set(tx, 0, tz);
    const speed = 6 - (state.bac / 100) * 3;
    g.position.lerp(target.current, Math.min(1, dt * speed));
    const dx = target.current.x - g.position.x;
    const dz = target.current.z - g.position.z;
    const moving = Math.hypot(dx, dz) > 0.06;
    if (moving !== walking) setWalking(moving);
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
  const pouring = state.action === "pouring" || DEV_ACTION === "pour";
  const serving = state.action === "serving" || DEV_ACTION === "serve";
  const drinking = state.action === "drinking" || DEV_ACTION === "drink";
  const slumped = state.slumped || DEV_ACTION === "slump";
  const holding = state.holding ?? (DEV_ACTION && DEV_ACTION !== "slump" ? "beer" : null);

  const rightArm: ArmPose = slumped ? SLUMP_ARM : waking ? FOREHEAD : drinking ? DRINK : serving ? SERVE : pouring ? UNDER_SPOUT : REST;
  const leftArm: ArmPose = slumped ? SLUMP_ARM : pouring ? TAP_HAND : REST;
  const pose: BodyPose = {
    lean: slumped ? 1.25 : 0.03,
    headTilt: tier >= 2 && !slumped ? 0.14 : 0,
    left: leftArm,
    right: rightArm,
  };
  return (
    <group ref={group} position={[...servePosition(state.stand)]}>
      {/* Duckboard: the bartender stands 12 cm up so the shoulders clear the 1.1 m bar like a real one's do. */}
      <group ref={sway} position={[0, DUCKBOARD, 0]}>
        {/* Own boundary: a model still loading must not suspend the parent, which would hide the
            whole scene and tear down every drei <Html> root (React then throws on the stale unmount). */}
        <Suspense fallback={null}>
          <PackFigure
            outfit={BARTENDER_OUTFIT}
            height={HEIGHT}
            standing
            pose={pose}
            hat="none"
            hatColor=""
            props={[]}
            still={reducedMotion}
            walking={walking}
            towel={slumped ? "none" : tier >= 2 ? "elbow" : "shoulder"}
            gaze={serving || pouring ? { yaw: 0, pitch: 0.3 } : "wander"}
            rightHand={
              holding && !drinking ? (
                <group rotation={[pouring ? -0.15 : 0, 0, 0]}>
                  <Glass drink={holding} level={pouring ? Math.min(1, state.actionProgress) : 1} />
                </group>
              ) : holding && drinking ? (
                <Glass drink={holding} level={Math.max(0, 1 - state.actionProgress)} />
              ) : undefined
            }
            phase={2.3}
          />
        </Suspense>
        {/* The towel on the floor while slumped. */}
        {slumped && (
          <mesh geometry={geo.box(0.22, 0.02, 0.16)} position={[-0.35, 0.01, -0.1]} rotation={[0, 0.5, 0]}>
            <meshStandardMaterial color="#d9d2c0" roughness={1} />
          </mesh>
        )}
      </group>
    </group>
  );
}
