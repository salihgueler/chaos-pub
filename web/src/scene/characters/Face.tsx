import { memo } from "react";
import { geo, RIG } from "./rig";

export type HairStyle = "crop" | "sidepart" | "bob" | "tiedback" | "bald";
export type Expression = "neutral" | "smile" | "frown" | "open" | "tight";

export interface FaceProps {
  readonly skin: string;
  readonly hairColor: string;
  readonly hair: HairStyle;
  readonly expression: Expression;
  /** Brow angle in radians: 0 flat, positive = outer ends up (pleased), negative = inner ends down (cross). */
  readonly brow: number;
  readonly glasses?: boolean;
  readonly freckles?: boolean;
  readonly noseColor?: string;
  /** Eye lids down (0 open, 1 closed), used for the drunk bartender. */
  readonly lids?: number;
  /** Cheek blush 0..1. */
  readonly blush?: number;
  /** Pupil offset, -1..1 each; the head turns too, this is the last few degrees. */
  readonly gazeX?: number;
  readonly gazeY?: number;
  /** One brow up, the other down (radians added to the left, subtracted from the right): the puzzled look. */
  readonly browAsym?: number;
}

const EYE_WHITE = "#f4efe6";
const PUPIL = "#1a1210";
const LIP = "#7a3b32";
const MOUTH_DARK = "#3a1a14";

function darken(hex: string, amount: number): string {
  const n = parseInt(hex.slice(1), 16);
  const f = (v: number): number => Math.max(0, Math.round(v * (1 - amount)));
  return `#${((f(n >> 16) << 16) | (f((n >> 8) & 255) << 8) | f(n & 255)).toString(16).padStart(6, "0")}`;
}

/**
 * The head: an egg-shaped sphere with eyes, brows, mouth, nose and ears on the front
 * hemisphere, hair on top. Local +z is the direction the face points. Section 4 of
 * docs/character-design.md.
 */
function FaceInner(p: FaceProps): React.JSX.Element {
  const r = RIG.headR;
  const front = r * 0.86;
  const eyeY = 0.012;
  const browY = eyeY + 0.034;
  const lids = p.lids ?? 0;
  const blush = p.blush ?? 0;
  const gx = (p.gazeX ?? 0) * 0.007;
  const gy = (p.gazeY ?? 0) * 0.006;
  const mouth = (): React.JSX.Element => {
    switch (p.expression) {
      case "smile":
        return <mesh geometry={geo.torus(0.024, 0.0045, 1.1)} position={[0, -0.045, front + 0.004]} rotation={[0, 0, -Math.PI / 2 - 0.55]}><meshStandardMaterial color={LIP} roughness={0.8} /></mesh>;
      case "frown":
        return <mesh geometry={geo.torus(0.022, 0.0045, 1.0)} position={[0, -0.058, front + 0.004]} rotation={[0, 0, Math.PI / 2 - 0.5]}><meshStandardMaterial color={LIP} roughness={0.8} /></mesh>;
      case "open":
        return <mesh geometry={geo.sphere(0.014, 12)} position={[0, -0.05, front + 0.002]} scale={[1, 0.75, 0.5]}><meshStandardMaterial color={MOUTH_DARK} roughness={0.9} /></mesh>;
      case "tight":
        return <mesh geometry={geo.box(0.04, 0.005, 0.004)} position={[0, -0.05, front + 0.004]}><meshStandardMaterial color={LIP} roughness={0.8} /></mesh>;
      default:
        return <mesh geometry={geo.box(0.03, 0.005, 0.004)} position={[0, -0.05, front + 0.004]}><meshStandardMaterial color={LIP} roughness={0.8} /></mesh>;
    }
  };

  return (
    <group>
      <mesh geometry={geo.sphere(r, 20)} scale={[1, RIG.headScaleY, 1]} castShadow>
        <meshStandardMaterial color={p.skin} roughness={0.85} />
      </mesh>
      {/* Eyes */}
      {[-1, 1].map((s) => (
        <group key={s} position={[s * 0.038, eyeY, front]}>
          <mesh geometry={geo.sphere(0.016, 12)}>
            <meshStandardMaterial color={EYE_WHITE} roughness={0.4} />
          </mesh>
          <mesh geometry={geo.sphere(0.009, 10)} position={[gx, gy, 0.011]}>
            <meshStandardMaterial color={PUPIL} roughness={0.3} />
          </mesh>
          {lids > 0 && (
            <mesh geometry={geo.sphere(0.017, 12)} position={[0, 0.017 - lids * 0.017, 0.001]} scale={[1, lids * 0.9, 1]}>
              <meshStandardMaterial color={p.skin} roughness={0.85} />
            </mesh>
          )}
          {/* Brow: rotated around z so inner or outer end drops. */}
          <mesh geometry={geo.box(0.046, 0.008, 0.006)} position={[0, browY - eyeY + (p.brow < 0 ? -0.004 : 0) + s * -1 * (p.browAsym ?? 0) * 0.03, 0.003]} rotation={[0, 0, -s * p.brow + (p.browAsym ?? 0) * 0.5]}>
            <meshStandardMaterial color={p.hairColor} roughness={0.9} />
          </mesh>
          {blush > 0 && (
            <mesh geometry={geo.sphere(0.022, 10)} position={[s * 0.02, -0.04, -0.012]} scale={[1, 0.6, 0.3]}>
              <meshStandardMaterial color="#d98a7a" transparent opacity={0.55 * blush} roughness={1} />
            </mesh>
          )}
        </group>
      ))}
      <mesh geometry={geo.sphere(0.014, 10)} position={[0, -0.016, front + 0.012]}>
        <meshStandardMaterial color={p.noseColor ?? darken(p.skin, 0.1)} roughness={0.85} />
      </mesh>
      {mouth()}
      {/* Ears */}
      {[-1, 1].map((s) => (
        <mesh key={s} geometry={geo.sphere(0.02, 10)} position={[s * 0.105, 0, 0]}>
          <meshStandardMaterial color={p.skin} roughness={0.85} />
        </mesh>
      ))}
      {p.freckles && [-0.03, -0.018, -0.006, 0.006, 0.018, 0.03].map((x, i) => (
        <mesh key={i} geometry={geo.sphere(0.004, 6)} position={[x, -0.022 + (i % 2) * 0.008, front + 0.01 - Math.abs(x) * 0.25]}>
          <meshStandardMaterial color={darken(p.skin, 0.3)} roughness={1} />
        </mesh>
      ))}
      {p.glasses && (
        <group position={[0, eyeY, front + 0.012]}>
          {[-1, 1].map((s) => (
            <mesh key={s} geometry={geo.torus(0.028, 0.003)} position={[s * 0.038, 0, 0]}>
              <meshStandardMaterial color="#2b2520" roughness={0.4} metalness={0.3} />
            </mesh>
          ))}
          <mesh geometry={geo.box(0.022, 0.004, 0.004)} position={[0, 0.004, 0]}>
            <meshStandardMaterial color="#2b2520" roughness={0.4} />
          </mesh>
        </group>
      )}
      <Hair style={p.hair} color={p.hairColor} />
    </group>
  );
}

function Hair({ style, color }: { readonly style: HairStyle; readonly color: string }): React.JSX.Element | null {
  const r = RIG.headR + 0.006;
  const mat = <meshStandardMaterial color={color} roughness={0.9} />;
  switch (style) {
    case "bald":
      return (
        <group>
          {[-1, 1].map((s) => (
            <mesh key={s} geometry={geo.sphere(0.05, 10)} position={[s * 0.09, -0.01, -0.02]} scale={[0.5, 1, 1.2]}>
              {mat}
            </mesh>
          ))}
        </group>
      );
    case "crop":
      // Tilted back so it covers the crown and the back of the head, which is what the camera sees of the bartender.
      return <mesh geometry={geo.hemisphere(r)} position={[0, 0.012, -0.012]} rotation={[-0.55, 0, 0]} scale={[1, 0.85, 1]}>{mat}</mesh>;
    case "sidepart":
      return <mesh geometry={geo.hemisphere(r)} position={[0.008, 0.028, -0.006]} rotation={[0.1, 0, 0.18]} scale={[1, 0.85, 1.05]}>{mat}</mesh>;
    case "bob":
      return (
        <group>
          <mesh geometry={geo.hemisphere(r)} position={[0, 0.025, -0.01]} rotation={[0.12, 0, 0]} scale={[1.02, 1.0, 1.05]}>{mat}</mesh>
          <mesh geometry={geo.cylinder(r * 1.02, r * 0.98, 0.1, 16)} position={[0, -0.02, -0.03]} scale={[1, 1, 0.8]}>{mat}</mesh>
        </group>
      );
    case "tiedback":
      return (
        <group>
          <mesh geometry={geo.hemisphere(r)} position={[0, 0.025, -0.006]} scale={[1, 0.8, 1]}>{mat}</mesh>
          <mesh geometry={geo.sphere(0.04, 10)} position={[0, 0.01, -0.12]}>{mat}</mesh>
        </group>
      );
  }
}

export const Face = memo(FaceInner);
