import { PALETTE, ROOM } from "./theme";
import { seatPosition } from "./layout";

/** Five pub stools along the far curve: turned mahogany column, brass foot ring, green leather cushion with brass piping. */
export function Stools(): React.JSX.Element {
  const positions = Array.from({ length: ROOM.stoolCount }, (_, i) => seatPosition(i));
  return (
    <group>
      {positions.map(([x, , z], i) => (
        <group key={i} position={[x, 0, z]}>
          <mesh position={[0, 0.02, 0]} receiveShadow>
            <cylinderGeometry args={[0.2, 0.23, 0.04, 24]} />
            <meshStandardMaterial color={PALETTE.mahogany} roughness={0.55} />
          </mesh>
          <mesh position={[0, 0.38, 0]} castShadow>
            <cylinderGeometry args={[0.035, 0.05, 0.72, 12]} />
            <meshStandardMaterial color={PALETTE.mahogany} roughness={0.55} />
          </mesh>
          {/* Turned bulge halfway up the column. */}
          <mesh position={[0, 0.3, 0]}>
            <sphereGeometry args={[0.065, 12, 10]} />
            <meshStandardMaterial color={PALETTE.mahogany} roughness={0.55} />
          </mesh>
          <mesh position={[0, 0.2, 0]} rotation={[Math.PI / 2, 0, 0]}>
            <torusGeometry args={[0.17, 0.012, 8, 32]} />
            <meshStandardMaterial color={PALETTE.brass} metalness={0.9} roughness={0.3} />
          </mesh>
          {[0, 1, 2, 3].map((k) => (
            <mesh key={k} position={[Math.cos((k / 4) * Math.PI * 2) * 0.1, 0.2, Math.sin((k / 4) * Math.PI * 2) * 0.1]} rotation={[0, -(k / 4) * Math.PI * 2, Math.PI / 2]}>
              <cylinderGeometry args={[0.008, 0.008, 0.14, 6]} />
              <meshStandardMaterial color={PALETTE.brass} metalness={0.9} roughness={0.3} />
            </mesh>
          ))}
          <mesh position={[0, 0.76, 0]} castShadow>
            <cylinderGeometry args={[0.21, 0.19, 0.09, 24]} />
            <meshStandardMaterial color={PALETTE.cushion} roughness={0.75} />
          </mesh>
          <mesh position={[0, 0.805, 0]} rotation={[Math.PI / 2, 0, 0]}>
            <torusGeometry args={[0.2, 0.012, 8, 32]} />
            <meshStandardMaterial color={PALETTE.brass} metalness={0.9} roughness={0.3} />
          </mesh>
        </group>
      ))}
    </group>
  );
}
