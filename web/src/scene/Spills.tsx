import type { SpillState } from "@chaos-pub/shared";
import { servePosition } from "./layout";

/** Flat dark discs on the floor inside the bar that fade over 25 seconds (PRD section 3). */
export function Spills({ spills }: { readonly spills: readonly SpillState[] }): React.JSX.Element {
  return (
    <group>
      {spills.map((sp) => {
        const [x, , z] = servePosition(sp.seat);
        const fade = Math.max(0, 1 - sp.age / 25);
        const spread = 0.18 + Math.min(1, sp.age / 3) * 0.12;
        return (
          <group key={sp.id} position={[x * 0.92, 0.012, z * 0.92]}>
            <mesh rotation={[-Math.PI / 2, 0, 0]}>
              <circleGeometry args={[spread, 20]} />
              <meshStandardMaterial color="#2a1308" roughness={0.3} transparent opacity={0.85 * fade} />
            </mesh>
            {/* A few shards, only while fresh. */}
            {sp.age < 12 &&
              [0, 1, 2].map((i) => (
                <mesh key={i} position={[Math.cos(i * 2.1) * 0.12, 0.01, Math.sin(i * 2.1) * 0.12]} rotation={[-Math.PI / 2, 0, i]}>
                  <planeGeometry args={[0.05, 0.03]} />
                  <meshStandardMaterial color="#cfe3ea" roughness={0.1} metalness={0.3} transparent opacity={0.9 * fade} />
                </mesh>
              ))}
          </group>
        );
      })}
    </group>
  );
}
