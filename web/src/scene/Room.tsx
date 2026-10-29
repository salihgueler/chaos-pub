import { PALETTE, ROOM } from "./theme";

/** Floor, walls with shoulder-height panelling and cream above, teal plank ceiling, back bar with mirror. */
export function Room(): React.JSX.Element {
  const { width, depth, height } = ROOM;
  const panelHeight = 1.5;
  const half = { w: width / 2, d: depth / 2 };

  const wall = (key: string, position: [number, number, number], rotationY: number, length: number): React.JSX.Element => (
    <group key={key} position={position} rotation={[0, rotationY, 0]}>
      <mesh position={[0, panelHeight / 2, 0]} receiveShadow>
        <boxGeometry args={[length, panelHeight, 0.08]} />
        <meshStandardMaterial color={PALETTE.panelling} roughness={0.7} />
      </mesh>
      <mesh position={[0, panelHeight + (height - panelHeight) / 2, 0]} receiveShadow>
        <boxGeometry args={[length, height - panelHeight, 0.06]} />
        <meshStandardMaterial color={PALETTE.cream} roughness={0.95} />
      </mesh>
      {/* Dado rail where the panelling meets the cream. */}
      <mesh position={[0, panelHeight, 0.05]}>
        <boxGeometry args={[length, 0.05, 0.05]} />
        <meshStandardMaterial color={PALETTE.mahogany} roughness={0.6} />
      </mesh>
    </group>
  );

  return (
    <group>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0, 0]} receiveShadow>
        <planeGeometry args={[width, depth]} />
        <meshStandardMaterial color={PALETTE.floor} roughness={0.9} />
      </mesh>
      {/* Ceiling: teal planks, drawn as narrow boxes so the plank lines read without a texture. */}
      <group position={[0, height, 0]}>
        {Array.from({ length: 30 }, (_, i) => (
          <mesh key={i} position={[-half.w + (i + 0.5) * (width / 30), 0, 0]}>
            <boxGeometry args={[width / 30 - 0.015, 0.04, depth]} />
            <meshStandardMaterial color={PALETTE.ceiling} roughness={0.85} />
          </mesh>
        ))}
      </group>
      {wall("back", [0, 0, -half.d], 0, width)}
      {wall("left", [-half.w, 0, 0], Math.PI / 2, depth)}
      {wall("right", [half.w, 0, 0], -Math.PI / 2, depth)}
      {/* Back bar: a mirrored panel and a shelf of bottles behind the far curve. */}
      <group position={[0, 0, -half.d + 0.12]}>{/* back bar sits on the far wall */}
        <mesh position={[0, 1.9, 0]}>
          <boxGeometry args={[3.6, 1.1, 0.04]} />
          <meshStandardMaterial color={PALETTE.mirror} roughness={0.08} metalness={0.9} />
        </mesh>
        <mesh position={[0, 1.33, 0.1]}>
          <boxGeometry args={[3.8, 0.05, 0.28]} />
          <meshStandardMaterial color={PALETTE.mahogany} roughness={0.6} />
        </mesh>
        {Array.from({ length: 11 }, (_, i) => {
          const x = -1.6 + i * 0.32;
          const tint = ["#6b2d1f", "#2f5d3a", "#c89b3c", "#3c3c5a", "#8a3b2a"][i % 5] ?? "#444";
          return (
            <mesh key={i} position={[x, 1.33 + 0.16, 0.1]}>
              <cylinderGeometry args={[0.035, 0.04, 0.3, 10]} />
              <meshStandardMaterial color={tint} roughness={0.2} transparent opacity={0.85} />
            </mesh>
          );
        })}
      </group>
      {/* Chalkboard menu on the left wall, happy hour board on the back wall above the mirror. */}
      <mesh position={[-half.w + 0.06, 2.0, -1.6]} rotation={[0, Math.PI / 2, 0]}>
        <boxGeometry args={[1.3, 0.9, 0.03]} />
        <meshStandardMaterial color={PALETTE.chalkboard} roughness={0.95} />
      </mesh>
      <mesh position={[0, 2.75, -half.d + 0.12]}>
        <boxGeometry args={[1.6, 0.4, 0.03]} />
        <meshStandardMaterial color={PALETTE.chalkboard} roughness={0.95} />
      </mesh>
    </group>
  );
}
