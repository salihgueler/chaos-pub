import { useRef } from "react";
import { useFrame } from "@react-three/fiber";
import type { Group } from "three";
import { PALETTE, ROOM } from "./theme";
import { usePub } from "../store";

const PANES = [PALETTE.pendantAmber, PALETTE.pendantGreen, PALETTE.pendantRed, PALETTE.pendantCream, PALETTE.pendantAmber, PALETTE.pendantGreen] as const;

/**
 * The stained-glass pendant over the bar: six emissive panes leaning outward as a
 * shallow cone, a brass cap and rim, a chain to the ceiling, and the scene's one
 * warm point light. The group pivots at the ceiling so the sway (milestone 3, above
 * BAC 70) swings the whole lamp; held at zero until then and under reduced motion.
 */
export function Pendant(): React.JSX.Element {
  const group = useRef<Group>(null);
  const reducedMotion = usePub((s) => s.reducedMotion);
  const bac = usePub((s) => s.snapshot?.bartender.bac ?? 0);

  useFrame(({ clock }) => {
    if (!group.current) return;
    const swayAmount = reducedMotion || bac < 70 ? 0 : ((bac - 70) / 30) * 0.08;
    group.current.rotation.z = Math.sin(clock.elapsedTime * 1.1) * swayAmount;
  });

  const drop = ROOM.height - ROOM.pendant.bulbHeight; // chain plus shade
  const shadeHeight = 0.42;
  const chainLength = drop - shadeHeight;
  const topRadius = 0.1;
  const bottomRadius = 0.5;
  const slant = Math.hypot(bottomRadius - topRadius, shadeHeight);
  const tilt = Math.atan2(bottomRadius - topRadius, shadeHeight); // lean of each pane from vertical

  return (
    <group ref={group} position={[0, ROOM.height, ROOM.pendant.z]}>
      <mesh position={[0, -chainLength / 2, 0]}>
        <cylinderGeometry args={[0.008, 0.008, chainLength, 6]} />
        <meshStandardMaterial color={PALETTE.brass} metalness={0.9} roughness={0.3} />
      </mesh>
      <group position={[0, -chainLength, 0]}>
        <mesh>
          <cylinderGeometry args={[topRadius + 0.02, topRadius + 0.02, 0.05, 24]} />
          <meshStandardMaterial color={PALETTE.brass} metalness={0.9} roughness={0.3} />
        </mesh>
        {PANES.map((colour, i) => {
          const angle = (i / PANES.length) * Math.PI * 2;
          const midRadius = (topRadius + bottomRadius) / 2;
          const paneWidth = 2 * midRadius * Math.tan(Math.PI / PANES.length) * 1.04;
          return (
            <group key={i} rotation={[0, -angle, 0]}>
              <mesh position={[midRadius, -shadeHeight / 2, 0]} rotation={[0, 0, tilt]}>
                <boxGeometry args={[0.012, slant, paneWidth]} />
                <meshStandardMaterial color={colour} emissive={colour} emissiveIntensity={0.6} roughness={0.4} transparent opacity={0.92} />
              </mesh>
            </group>
          );
        })}
        <mesh position={[0, -shadeHeight, 0]} rotation={[Math.PI / 2, 0, 0]}>
          <torusGeometry args={[bottomRadius, 0.015, 8, 48]} />
          <meshStandardMaterial color={PALETTE.brass} metalness={0.9} roughness={0.3} />
        </mesh>
        <mesh position={[0, -shadeHeight * 0.55, 0]}>
          <sphereGeometry args={[0.06, 12, 12]} />
          <meshStandardMaterial color="#ffd9a0" emissive="#ffc072" emissiveIntensity={2} />
        </mesh>
        <pointLight position={[0, -shadeHeight - 0.08, 0]} color="#ffb869" intensity={40} distance={14} decay={2} castShadow shadow-mapSize={[1024, 1024]} shadow-bias={-0.0005} />
      </group>
    </group>
  );
}
