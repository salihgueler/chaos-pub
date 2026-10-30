import { useRef } from "react";
import { useFrame } from "@react-three/fiber";
import type { Group } from "three";
import { PALETTE, ROOM } from "./theme";
import { usePub } from "../store";

const PANES = [PALETTE.pendantAmber, PALETTE.pendantGreen, PALETTE.pendantRed, PALETTE.pendantCream, PALETTE.pendantAmber, PALETTE.pendantGreen] as const;

/**
 * Two stained-glass pendants over the bar, one each side of the taps so the notice
 * board between them stays readable. Six emissive panes lean outward as a shallow
 * cone with brass leading between them, a brass cap and rim, a chain to the ceiling,
 * and a warm point light under each. The group pivots at the ceiling so the sway
 * (above BAC 70) swings the whole lamp; held at zero until then and under reduced motion.
 */
export function Pendant(): React.JSX.Element {
  return (
    <>
      <Lamp x={-ROOM.pendant.x} phase={0} />
      <Lamp x={ROOM.pendant.x} phase={1.3} />
    </>
  );
}

function Lamp({ x, phase }: { readonly x: number; readonly phase: number }): React.JSX.Element {
  const group = useRef<Group>(null);
  const reducedMotion = usePub((s) => s.reducedMotion);
  const bac = usePub((s) => s.snapshot?.bartender.bac ?? 0);

  useFrame(({ clock }) => {
    if (!group.current) return;
    const swayAmount = reducedMotion || bac < 70 ? 0 : ((bac - 70) / 30) * 0.08;
    group.current.rotation.z = Math.sin(clock.elapsedTime * 1.1 + phase) * swayAmount;
  });

  const { bottomRadius, shadeHeight } = ROOM.pendant;
  const drop = ROOM.height - ROOM.pendant.bulbHeight; // chain plus shade
  const chainLength = drop - shadeHeight;
  const topRadius = 0.08;
  const slant = Math.hypot(bottomRadius - topRadius, shadeHeight);
  const tilt = Math.atan2(bottomRadius - topRadius, shadeHeight); // lean of each pane from vertical
  const midRadius = (topRadius + bottomRadius) / 2;
  const paneWidth = 2 * midRadius * Math.tan(Math.PI / PANES.length) * 1.02;

  return (
    <group ref={group} position={[x, ROOM.height, ROOM.pendant.z]}>
      <mesh position={[0, -0.02, 0]}>
        <cylinderGeometry args={[0.07, 0.07, 0.03, 16]} />
        <meshStandardMaterial color={PALETTE.brass} metalness={0.9} roughness={0.3} />
      </mesh>
      <mesh position={[0, -chainLength / 2, 0]}>
        <cylinderGeometry args={[0.007, 0.007, chainLength, 6]} />
        <meshStandardMaterial color={PALETTE.brass} metalness={0.9} roughness={0.3} />
      </mesh>
      <group position={[0, -chainLength, 0]}>
        <mesh>
          <cylinderGeometry args={[topRadius + 0.02, topRadius + 0.02, 0.05, 24]} />
          <meshStandardMaterial color={PALETTE.brass} metalness={0.9} roughness={0.3} />
        </mesh>
        {PANES.map((colour, i) => {
          const angle = (i / PANES.length) * Math.PI * 2;
          return (
            <group key={i} rotation={[0, -angle, 0]}>
              <mesh position={[midRadius, -shadeHeight / 2, 0]} rotation={[0, 0, tilt]}>
                <boxGeometry args={[0.01, slant, paneWidth]} />
                <meshStandardMaterial color={colour} emissive={colour} emissiveIntensity={0.85} roughness={0.35} transparent opacity={0.94} />
              </mesh>
              {/* Brass leading on the seam between this pane and the next. */}
              <group rotation={[0, -Math.PI / PANES.length, 0]}>
                <mesh position={[midRadius, -shadeHeight / 2, 0]} rotation={[0, 0, tilt]}>
                  <boxGeometry args={[0.016, slant + 0.01, 0.012]} />
                  <meshStandardMaterial color={PALETTE.brass} metalness={0.9} roughness={0.3} />
                </mesh>
              </group>
            </group>
          );
        })}
        <mesh position={[0, -shadeHeight, 0]} rotation={[Math.PI / 2, 0, 0]}>
          <torusGeometry args={[bottomRadius, 0.013, 8, 48]} />
          <meshStandardMaterial color={PALETTE.brass} metalness={0.9} roughness={0.3} />
        </mesh>
        <mesh position={[0, -shadeHeight * 0.6, 0]}>
          <sphereGeometry args={[0.045, 12, 12]} />
          <meshStandardMaterial color="#ffe3b0" emissive="#ffc072" emissiveIntensity={3} />
        </mesh>
        <pointLight position={[0, -shadeHeight - 0.05, 0]} color="#ffb869" intensity={15} distance={12} decay={2} castShadow shadow-mapSize={[1024, 1024]} shadow-bias={-0.0005} />
      </group>
    </group>
  );
}
