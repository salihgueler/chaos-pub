import { useRef } from "react";
import { useFrame } from "@react-three/fiber";
import { Group, Vector3 } from "three";
import type { BartenderState, Drink } from "@chaos-pub/shared";
import { servePosition, TAPS_POSITION } from "./layout";
import { usePub } from "../store";

const GLASS_TINT: Readonly<Record<Drink, string>> = { beer: "#d9a23a", wine: "#7a1f2e", cola: "#3a2418", water: "#bcd8e6" };

/**
 * White shirt, black waistcoat, towel on the shoulder (PRD section 3). Walks between
 * the taps and the serving spot by lerping on actionProgress; sways with BAC
 * (milestone 3 raises it; here BAC is 0 so the sway is 0).
 */
export function Bartender({ state }: { readonly state: BartenderState }): React.JSX.Element {
  const group = useRef<Group>(null);
  const reducedMotion = usePub((s) => s.reducedMotion);
  const target = useRef(new Vector3(...TAPS_POSITION));

  useFrame(({ clock }, dt) => {
    const g = group.current;
    if (!g) return;
    // Where should the bartender be right now?
    const [tx, , tz] = state.action === "serving" && state.targetSeat !== null ? servePosition(state.targetSeat) : TAPS_POSITION;
    target.current.set(tx, 0, tz);
    g.position.lerp(target.current, Math.min(1, dt * 6));
    // Face the direction of travel, or the patrons when still.
    const dx = target.current.x - g.position.x;
    const dz = target.current.z - g.position.z;
    if (Math.hypot(dx, dz) > 0.02) g.rotation.y = Math.atan2(dx, dz);
    else g.rotation.y = Math.atan2(g.position.x, g.position.z) + Math.PI;
    // Sway grows with BAC; nothing at 0, and nothing under reduced motion.
    const sway = reducedMotion ? 0 : (state.bac / 100) * 0.12;
    g.rotation.z = Math.sin(clock.elapsedTime * 1.7) * sway;
    g.rotation.x = Math.sin(clock.elapsedTime * 1.1) * sway * 0.5;
  });

  const pouring = state.action === "pouring";
  const holding = state.holding;

  return (
    <group ref={group} position={[...TAPS_POSITION]} scale={0.92}>
      {/* Legs and trousers. */}
      <mesh position={[0, 0.45, 0]} castShadow>
        <cylinderGeometry args={[0.17, 0.2, 0.9, 10]} />
        <meshStandardMaterial color="#1c1a1a" roughness={0.9} />
      </mesh>
      {/* Shirt (torso capsule). */}
      <mesh position={[0, 1.2, 0]} castShadow>
        <capsuleGeometry args={[0.21, 0.5, 6, 12]} />
        <meshStandardMaterial color="#ece4d6" roughness={0.9} />
      </mesh>
      {/* Waistcoat: a slightly larger, shorter dark capsule over the shirt. */}
      <mesh position={[0, 1.12, 0]}>
        <capsuleGeometry args={[0.225, 0.34, 6, 12]} />
        <meshStandardMaterial color="#141414" roughness={0.8} />
      </mesh>
      {/* Towel on the left shoulder. */}
      <mesh position={[-0.2, 1.47, 0.02]} rotation={[0, 0, 0.4]}>
        <boxGeometry args={[0.1, 0.26, 0.05]} />
        <meshStandardMaterial color="#d9d2c0" roughness={1} />
      </mesh>
      {/* Head. */}
      <mesh position={[0, 1.72, 0]} castShadow>
        <sphereGeometry args={[0.17, 16, 16]} />
        <meshStandardMaterial color="#d8b595" roughness={0.9} />
      </mesh>
      {/* Arms: pouring raises the right arm toward the tap. */}
      <mesh position={[0.26, pouring ? 1.3 : 1.1, pouring ? 0.15 : 0]} rotation={[pouring ? -1.1 : 0, 0, pouring ? 0.2 : -0.1]}>
        <cylinderGeometry args={[0.05, 0.05, 0.5, 8]} />
        <meshStandardMaterial color="#ece4d6" roughness={0.9} />
      </mesh>
      <mesh position={[-0.26, 1.1, 0]} rotation={[0, 0, 0.1]}>
        <cylinderGeometry args={[0.05, 0.05, 0.5, 8]} />
        <meshStandardMaterial color="#ece4d6" roughness={0.9} />
      </mesh>
      {/* The glass in hand while pouring or carrying. */}
      {holding && (
        <mesh position={[0.3, pouring ? 1.08 : 1.0, 0.22]}>
          <cylinderGeometry args={holding === "wine" ? [0.05, 0.02, 0.14, 10] : [0.045, 0.04, 0.15, 10]} />
          <meshStandardMaterial color={GLASS_TINT[holding]} roughness={0.2} transparent opacity={0.85} />
        </mesh>
      )}
    </group>
  );
}
