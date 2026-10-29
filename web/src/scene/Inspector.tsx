import { memo } from "react";
import { Html } from "@react-three/drei";
import type { AlarmState } from "@chaos-pub/shared";
import { PALETTE, ROOM } from "./theme";

/**
 * PRD 6.8: the health inspector in the corner. Mood is the CloudWatch alarm state:
 * OK reads a paper on a stool by the door; ALARM stands with a clipboard.
 */
function InspectorInner({ alarm, reason }: { readonly alarm: AlarmState; readonly reason: string }): React.JSX.Element {
  const alarmed = alarm === "ALARM";
  const x = ROOM.width / 2 - 0.7;
  const z = 1.9;
  const bodyY = alarmed ? 0.95 : 0.76 + 0.5;
  return (
    <group position={[x, 0, z]} rotation={[0, -Math.PI / 2 - 0.4, 0]}>
      {!alarmed && (
        <mesh position={[0, 0.74, 0]}>
          <cylinderGeometry args={[0.2, 0.2, 0.08, 20]} />
          <meshStandardMaterial color={PALETTE.cushion} roughness={0.9} />
        </mesh>
      )}
      <mesh position={[0, bodyY, 0]} castShadow>
        <capsuleGeometry args={[0.19, 0.6, 6, 12]} />
        <meshStandardMaterial color="#5a6470" roughness={0.85} />
      </mesh>
      <mesh position={[0, bodyY + 0.6, 0]} castShadow>
        <sphereGeometry args={[0.16, 16, 16]} />
        <meshStandardMaterial color="#d8b595" roughness={0.9} />
      </mesh>
      {/* Paper (reading) or clipboard (alarmed), held in front. */}
      <mesh position={[0, bodyY + 0.15, 0.26]} rotation={[alarmed ? -0.2 : -0.9, 0, 0]}>
        <boxGeometry args={[0.22, 0.3, 0.01]} />
        <meshStandardMaterial color={alarmed ? "#8a5a2a" : "#f0ead8"} roughness={0.9} />
      </mesh>
      <Html position={[0, bodyY + 1.0, 0]} center distanceFactor={6} style={{ pointerEvents: "none" }}>
        <div className={`tag inspector ${alarmed ? "inspector--alarm" : ""}`} title={reason}>
          <div className="tag__name">Inspector</div>
          <div className="inspector__state">{alarm === "UNKNOWN" ? "…" : alarm}</div>
        </div>
      </Html>
    </group>
  );
}

export const Inspector = memo(InspectorInner);

/** Two small pink-and-amber lamps on the right wall (PRD section 3); the lights for them already exist in PubScene. */
export function WallLamps(): React.JSX.Element {
  const x = ROOM.width / 2 - 0.12;
  return (
    <group>
      {[-1.5, 0.8].map((z) => (
        <group key={z} position={[x, 2.2, z]} rotation={[0, -Math.PI / 2, 0]}>
          <mesh position={[0, 0, -0.08]}>
            <cylinderGeometry args={[0.02, 0.02, 0.16, 8]} />
            <meshStandardMaterial color={PALETTE.brass} metalness={0.9} roughness={0.3} />
          </mesh>
          <mesh rotation={[Math.PI, 0, 0]} position={[0, -0.02, 0]}>
            <coneGeometry args={[0.16, 0.18, 12, 1, true]} />
            <meshStandardMaterial color="#e8a8a0" emissive="#f0a070" emissiveIntensity={0.5} side={2} roughness={0.6} transparent opacity={0.9} />
          </mesh>
        </group>
      ))}
    </group>
  );
}
