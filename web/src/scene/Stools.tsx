import { PALETTE, ROOM } from "./theme";
import { seatPosition } from "./layout";

/** Five round stools with dark green cushions along the far curve, left to right from the bartender's side. */
export function Stools(): React.JSX.Element {
  const positions = Array.from({ length: ROOM.stoolCount }, (_, i) => seatPosition(i));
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
