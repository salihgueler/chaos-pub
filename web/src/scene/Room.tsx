import { MeshReflectorMaterial } from "@react-three/drei";
import { PALETTE, ROOM } from "./theme";
import { usePubTextures } from "./textures";

const BOTTLES = ["#5a2a1a", "#2c5a3a", "#c89b3c", "#2c2c48", "#8a3b2a", "#6a4a2a", "#1f4a2a", "#b8742a"] as const;

/**
 * Floor, walls with shoulder-height panelling and aged plaster above, dado and
 * skirting, teal plank ceiling with a cornice, a back bar with a mirror that
 * reflects the room, two shelves of bottles and a row of hanging glasses.
 */
export function Room(): React.JSX.Element {
  const { width, depth, height } = ROOM;
  const tex = usePubTextures();
  const panelHeight = 1.45;
  const half = { w: width / 2, d: depth / 2 };

  const wall = (key: string, position: [number, number, number], rotationY: number, length: number): React.JSX.Element => (
    <group key={key} position={position} rotation={[0, rotationY, 0]}>
      <mesh position={[0, panelHeight / 2, 0]} receiveShadow>
        <boxGeometry args={[length, panelHeight, 0.08]} />
        <meshStandardMaterial map={tex.panelling} color="#c9b39a" roughness={0.65} />
      </mesh>
      <mesh position={[0, panelHeight + (height - panelHeight) / 2, 0]} receiveShadow>
        <boxGeometry args={[length, height - panelHeight, 0.06]} />
        <meshStandardMaterial map={tex.plaster} color="#d8c7a6" roughness={0.95} />
      </mesh>
      {/* Dado rail, skirting and cornice. */}
      <mesh position={[0, panelHeight + 0.02, 0.06]}>
        <boxGeometry args={[length, 0.07, 0.06]} />
        <meshStandardMaterial color={PALETTE.mahogany} roughness={0.5} />
      </mesh>
      <mesh position={[0, 0.08, 0.055]}>
        <boxGeometry args={[length, 0.16, 0.05]} />
        <meshStandardMaterial color="#2a160c" roughness={0.6} />
      </mesh>
      <mesh position={[0, height - 0.08, 0.07]}>
        <boxGeometry args={[length, 0.16, 0.1]} />
        <meshStandardMaterial color="#d2c3a4" roughness={0.9} />
      </mesh>
    </group>
  );

  return (
    <group>
      <mesh rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
        <planeGeometry args={[width, depth]} />
        <meshStandardMaterial map={tex.floor} color="#cdb79c" roughness={0.85} />
      </mesh>
      {/* Ceiling planks run front to back. */}
      <mesh rotation={[Math.PI / 2, 0, Math.PI / 2]} position={[0, height, 0]}>
        <planeGeometry args={[depth, width]} />
        <meshStandardMaterial map={tex.ceiling} color="#b9d0d0" roughness={0.85} />
      </mesh>
      {wall("back", [0, 0, -half.d], 0, width)}
      {wall("left", [-half.w, 0, 0], Math.PI / 2, depth)}
      {wall("right", [half.w, 0, 0], -Math.PI / 2, depth)}

      {/* Back bar on the far wall: counter, mirror in a mahogany surround, two shelves, hanging glasses. */}
      <group position={[0, 0, -half.d + 0.12]}>
        <mesh position={[0, 0.5, 0.18]} castShadow receiveShadow>
          <boxGeometry args={[4.2, 1.0, 0.44]} />
          <meshStandardMaterial map={tex.barFront} color="#cdb79c" roughness={0.6} />
        </mesh>
        <mesh position={[0, 1.02, 0.18]} receiveShadow>
          <boxGeometry args={[4.3, 0.05, 0.5]} />
          <meshStandardMaterial map={tex.barTop} color="#d8c0a0" roughness={0.3} metalness={0.05} />
        </mesh>
        <mesh position={[0, 1.95, -0.02]}>
          <boxGeometry args={[3.9, 1.5, 0.06]} />
          <meshStandardMaterial color={PALETTE.mahogany} roughness={0.5} />
        </mesh>
        <mesh position={[0, 1.95, 0.02]}>
          <planeGeometry args={[3.6, 1.2]} />
          <MeshReflectorMaterial
            mirror={0.85}
            blur={[200, 60]}
            mixBlur={0.6}
            mixStrength={1.6}
            resolution={512}
            roughness={0.35}
            depthScale={0.6}
            minDepthThreshold={0.6}
            maxDepthThreshold={1.4}
            color="#8f9a9c"
            metalness={0.6}
          />
        </mesh>
        {[1.36, 1.72].map((y, shelf) => (
          <group key={y} position={[0, y, 0.08]}>
            <mesh receiveShadow>
              <boxGeometry args={[3.6, 0.035, 0.26]} />
              <meshStandardMaterial color={PALETTE.mahogany} roughness={0.5} />
            </mesh>
            {Array.from({ length: 14 }, (_, i) => {
              const x = -1.6 + i * 0.246 + (shelf ? 0.12 : 0);
              const tint = BOTTLES[(i + shelf * 3) % BOTTLES.length] ?? "#444";
              const h = 0.26 + ((i * 7 + shelf * 3) % 4) * 0.025;
              return (
                <group key={i} position={[x, 0.02, 0]}>
                  <mesh position={[0, h / 2, 0]}>
                    <cylinderGeometry args={[0.03, 0.034, h, 12]} />
                    <meshPhysicalMaterial color={tint} roughness={0.15} transmission={0.25} thickness={0.2} />
                  </mesh>
                  <mesh position={[0, h + 0.045, 0]}>
                    <cylinderGeometry args={[0.011, 0.016, 0.09, 8]} />
                    <meshPhysicalMaterial color={tint} roughness={0.15} transmission={0.25} thickness={0.2} />
                  </mesh>
                </group>
              );
            })}
          </group>
        ))}
        {/* Hanging glass rack over the back counter. */}
        <mesh position={[0, 2.78, 0.28]}>
          <boxGeometry args={[3.2, 0.04, 0.12]} />
          <meshStandardMaterial color={PALETTE.mahogany} roughness={0.5} />
        </mesh>
        {Array.from({ length: 12 }, (_, i) => (
          <mesh key={i} position={[-1.45 + i * 0.264, 2.66, 0.28]} rotation={[Math.PI, 0, 0]}>
            <cylinderGeometry args={[0.045, 0.012, 0.16, 10]} />
            <meshPhysicalMaterial color="#e8f0f0" roughness={0.05} transmission={0.8} thickness={0.05} transparent opacity={0.7} />
          </mesh>
        ))}
      </group>

      {/* Chalkboard backing on the back wall, left of the mirror, and the notice board above it. */}
      <mesh position={[-2.35, 2.7, -half.d + 0.1]}>
        <boxGeometry args={[1.2, 0.92, 0.03]} />
        <meshStandardMaterial color={PALETTE.chalkboard} roughness={0.95} />
      </mesh>
      <mesh position={[-2.35, 2.7, -half.d + 0.09]}>
        <boxGeometry args={[1.3, 1.02, 0.02]} />
        <meshStandardMaterial color={PALETTE.mahogany} roughness={0.5} />
      </mesh>
      <mesh position={[0, 2.95, -half.d + 0.1]}>
        <boxGeometry args={[2.1, 0.36, 0.03]} />
        <meshStandardMaterial color={PALETTE.chalkboard} roughness={0.95} />
      </mesh>

      {/* Left wall dressing: three framed prints and a dartboard. */}
      {[-2.6, -1.7, -0.8].map((z, i) => (
        <group key={z} position={[-half.w + 0.07, 2.15 + (i % 2) * 0.1, z]} rotation={[0, Math.PI / 2, 0]}>
          <mesh>
            <boxGeometry args={[0.46, 0.56, 0.03]} />
            <meshStandardMaterial color="#2a160c" roughness={0.5} />
          </mesh>
          <mesh position={[0, 0, 0.018]}>
            <planeGeometry args={[0.38, 0.48]} />
            <meshStandardMaterial color={["#7a6a4a", "#5a6a5a", "#8a5a3a"][i] ?? "#777"} roughness={0.9} />
          </mesh>
        </group>
      ))}
      <group position={[-half.w + 0.07, 1.9, 1.4]} rotation={[0, Math.PI / 2, 0]}>
        <mesh rotation={[Math.PI / 2, 0, 0]}>
          <cylinderGeometry args={[0.24, 0.24, 0.04, 32]} />
          <meshStandardMaterial color="#1a1a1a" roughness={0.9} />
        </mesh>
        {[0.2, 0.12, 0.05].map((r, i) => (
          <mesh key={r} position={[0, 0, 0.021 + i * 0.001]}>
            <ringGeometry args={[r - 0.035, r, 32]} />
            <meshStandardMaterial color={i === 1 ? "#1f6a3a" : "#b8413a"} roughness={0.9} />
          </mesh>
        ))}
      </group>
    </group>
  );
}
