import { useRef } from "react";
import { useFrame } from "@react-three/fiber";
import { Group, Vector3 } from "three";
import type { BartenderState, Drink } from "@chaos-pub/shared";
import { servePosition, TAPS_POSITION } from "./layout";
import { usePub } from "../store";

const GLASS_TINT: Readonly<Record<Drink, string>> = { beer: "#d9a23a", wine: "#7a1f2e", cola: "#3a2418", water: "#bcd8e6" };

/**
 * White shirt, black waistcoat, towel on the shoulder (PRD section 3). Walks between
 * the taps and the serving spot by lerping toward a target; sways with BAC; slumps
 * forward onto the bar when wasted. Reduced motion removes the sway only, since the
 * slump carries information.
 */
export function Bartender({ state }: { readonly state: BartenderState }): React.JSX.Element {
  const group = useRef<Group>(null);
  const body = useRef<Group>(null);
  const reducedMotion = usePub((s) => s.reducedMotion);
  const target = useRef(new Vector3(...TAPS_POSITION));

  useFrame(({ clock }, dt) => {
    const g = group.current;
    const b = body.current;
    if (!g || !b) return;
    const [tx, , tz] = state.action === "serving" && state.targetSeat !== null ? servePosition(state.targetSeat) : TAPS_POSITION;
    target.current.set(tx, 0, tz);
    // Drunk walk is slower and wobblier.
    const speed = 6 - (state.bac / 100) * 3;
    g.position.lerp(target.current, Math.min(1, dt * speed));
    const dx = target.current.x - g.position.x;
    const dz = target.current.z - g.position.z;
    if (Math.hypot(dx, dz) > 0.02) g.rotation.y = Math.atan2(dx, dz);
    else g.rotation.y = Math.atan2(g.position.x, g.position.z) + Math.PI;
    // Sway grows with BAC; nothing at 0, nothing under reduced motion.
    const sway = reducedMotion ? 0 : (state.bac / 100) * 0.14;
    const t = clock.elapsedTime;
    const wobble = Math.sin(t * 1.7) * sway;
    // Slump: pitch the whole body forward onto the bar and ease back up on waking.
    const slumpTarget = state.slumped ? 1.15 : 0;
    b.rotation.x += (slumpTarget - b.rotation.x) * Math.min(1, dt * 4);
    b.rotation.z = wobble;
    b.position.y = state.slumped ? -0.25 * (b.rotation.x / 1.15) : 0;
    g.rotation.x = Math.sin(t * 1.1) * sway * 0.4;
  });

  const pouring = state.action === "pouring";
  const holding = state.holding;

  return (
    <group ref={group} position={[...TAPS_POSITION]} scale={0.84}>
      <group ref={body}>
        <mesh position={[0, 0.45, 0]} castShadow>
          <cylinderGeometry args={[0.17, 0.2, 0.9, 10]} />
          <meshStandardMaterial color="#1c1a1a" roughness={0.9} />
        </mesh>
        <mesh position={[0, 1.2, 0]} castShadow>
          <capsuleGeometry args={[0.21, 0.5, 6, 12]} />
          <meshStandardMaterial color="#ece4d6" roughness={0.9} />
        </mesh>
        <mesh position={[0, 1.12, 0]}>
          <capsuleGeometry args={[0.225, 0.34, 6, 12]} />
          <meshStandardMaterial color="#141414" roughness={0.8} />
        </mesh>
        <mesh position={[-0.2, 1.47, 0.02]} rotation={[0, 0, 0.4]}>
          <boxGeometry args={[0.1, 0.26, 0.05]} />
          <meshStandardMaterial color="#d9d2c0" roughness={1} />
        </mesh>
        <mesh position={[0, 1.72, 0]} castShadow>
          <sphereGeometry args={[0.17, 16, 16]} />
          <meshStandardMaterial color="#d8b595" roughness={0.9} />
        </mesh>
        <mesh position={[0.26, pouring ? 1.3 : 1.1, pouring ? 0.15 : 0]} rotation={[pouring ? -1.1 : 0, 0, pouring ? 0.2 : -0.1]}>
          <cylinderGeometry args={[0.05, 0.05, 0.5, 8]} />
          <meshStandardMaterial color="#ece4d6" roughness={0.9} />
        </mesh>
        <mesh position={[-0.26, 1.1, 0]} rotation={[0, 0, 0.1]}>
          <cylinderGeometry args={[0.05, 0.05, 0.5, 8]} />
          <meshStandardMaterial color="#ece4d6" roughness={0.9} />
        </mesh>
        {holding && (
          <mesh position={[0.3, pouring ? 1.08 : 1.0, 0.22]}>
            <cylinderGeometry args={holding === "wine" ? [0.05, 0.02, 0.14, 10] : [0.045, 0.04, 0.15, 10]} />
            <meshStandardMaterial color={GLASS_TINT[holding]} roughness={0.2} transparent opacity={0.85} />
          </mesh>
        )}
      </group>
    </group>
  );
}
