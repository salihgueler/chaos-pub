import { PALETTE, ROOM } from "./theme";

/** Five round stools with dark green cushions along the far curve, left to right from the bartender's side. */
export function Stools(): React.JSX.Element {
  const positions = Array.from({ length: ROOM.stoolCount }, (_, i) => {
    // Spread across the far half-circle, leaving a margin at both ends.
    const t = (i + 0.5) / ROOM.stoolCount; // 0..1
    const [lo, hi] = ROOM.stoolSpread;
    const angle = Math.PI * (lo + (hi - lo) * t); // from right (0) around to left (PI), z negative
    return [Math.cos(angle) * ROOM.stoolRadius, 0, -Math.sin(angle) * ROOM.stoolRadius] as const;
  });
  return (
    <group>
      {positions.map(([x, , z], i) => (
        <group key={i} position={[x, 0, z]}>
          <mesh position={[0, 0.36, 0]} castShadow>
            <cylinderGeometry args={[0.03, 0.04, 0.72, 10]} />
            <meshStandardMaterial color={PALETTE.mahogany} roughness={0.6} />
          </mesh>
          <mesh position={[0, 0.02, 0]}>
            <cylinderGeometry args={[0.22, 0.24, 0.04, 20]} />
            <meshStandardMaterial color={PALETTE.mahogany} roughness={0.6} />
          </mesh>
          <mesh position={[0, 0.76, 0]} castShadow>
            <cylinderGeometry args={[0.2, 0.2, 0.08, 20]} />
            <meshStandardMaterial color={PALETTE.cushion} roughness={0.9} />
          </mesh>
        </group>
      ))}
    </group>
  );
}
