import { useRef, type ReactNode } from "react";
import { useFrame, type ThreeEvent } from "@react-three/fiber";
import type { Group } from "three";
import type { Hat } from "@chaos-pub/shared";
import { frame, geo, lerpTo, POSES, RIG, type BodyPose, type Build } from "./rig";
import type { Prop } from "./archetypes";
import { PALETTE } from "../theme";

export interface FigureProps {
  readonly build: Build;
  readonly standing: boolean;
  readonly pose: BodyPose;
  readonly coat: string;
  readonly skin: string;
  readonly hat: Hat;
  readonly hatColor: string;
  readonly props: readonly Prop[];
  /** Optional reduced-motion flag: poses still change, idle motion stops. */
  readonly still?: boolean;
  readonly onClick?: (e: ThreeEvent<MouseEvent>) => void;
  /** The head (a Face) goes here; it is placed at head height facing local +z. */
  readonly children?: ReactNode;
  /** What the right hand holds, rendered at the hand. */
  readonly rightHand?: ReactNode;
  /** Phase offset so five idle animations are not in step. */
  readonly phase?: number;
}

const BRASS = PALETTE.brass;
const SHOE = "#1f1612";

/**
 * Shared body for patrons, the bartender and the inspector (character design
 * sections 3 and 6). Pose changes ease through one useFrame; nothing pops.
 */
export function Figure(p: FigureProps): React.JSX.Element {
  const f = frame(p.build, p.standing);
  const torso = useRef<Group>(null);
  const head = useRef<Group>(null);
  const lSh = useRef<Group>(null);
  const rSh = useRef<Group>(null);
  const lEl = useRef<Group>(null);
  const rEl = useRef<Group>(null);
  const phase = p.phase ?? 0;

  useFrame(({ clock }, dt) => {
    const t = clock.elapsedTime + phase;
    const k = 5;
    const breathe = p.still ? 0 : Math.sin(t * 1.3) * 0.012;
    const shift = p.still ? 0 : Math.sin(t * 0.45) * 0.02;
    if (torso.current) {
      torso.current.rotation.x = lerpTo(torso.current.rotation.x, p.pose.lean, dt, k);
      torso.current.rotation.z = lerpTo(torso.current.rotation.z, shift, dt, 2);
      torso.current.position.y = f.hipTop + breathe;
    }
    if (head.current) head.current.rotation.z = lerpTo(head.current.rotation.z, p.pose.headTilt, dt, k);
    const arms: [Group | null, Group | null, typeof p.pose.left, number][] = [
      [lSh.current, lEl.current, p.pose.left, -1],
      [rSh.current, rEl.current, p.pose.right, 1],
    ];
    for (const [sh, el, pose, side] of arms) {
      if (!sh || !el) continue;
      sh.rotation.x = lerpTo(sh.rotation.x, pose.shoulderX, dt, k);
      sh.rotation.z = lerpTo(sh.rotation.z, -side * pose.shoulderZ, dt, k);
      el.rotation.x = lerpTo(el.rotation.x, pose.elbowX, dt, k);
    }
  });

  const r = p.build.torsoR;
  const torsoLen = Math.max(0.04, RIG.torsoTotal - 2 * r);
  const shoulderX = r + 0.01;
  const localShoulderY = RIG.torsoTotal - r;
  const localNeckY = RIG.torsoTotal;
  const localHeadY = localNeckY + RIG.neckH + RIG.headR * RIG.headScaleY;
  const has = (x: Prop): boolean => p.props.includes(x);
  const onClick = p.onClick ?? ((): void => undefined);
  const sleeveSkin = has("sleeve");

  const arm = (side: -1 | 1, shRef: React.RefObject<Group | null>, elRef: React.RefObject<Group | null>, holding?: ReactNode): React.JSX.Element => (
    <group ref={shRef} position={[side * shoulderX, localShoulderY, 0]}>
      <mesh geometry={geo.sphere(RIG.shoulderR, 12)} castShadow>
        <meshStandardMaterial color={p.coat} roughness={0.85} />
      </mesh>
      <mesh geometry={geo.capsule(RIG.upperArmR, RIG.upperArm - 2 * RIG.upperArmR)} position={[0, -RIG.upperArm / 2, 0]} castShadow>
        <meshStandardMaterial color={p.coat} roughness={0.85} />
      </mesh>
      {has("garters") && (
        <mesh geometry={geo.torus(RIG.upperArmR + 0.004, 0.006)} position={[0, -RIG.upperArm * 0.35, 0]} rotation={[Math.PI / 2, 0, 0]}>
          <meshStandardMaterial color={BRASS} metalness={0.9} roughness={0.3} />
        </mesh>
      )}
      <group ref={elRef} position={[0, -RIG.upperArm, 0]}>
        <mesh geometry={geo.capsule(RIG.forearmR, RIG.forearm - 2 * RIG.forearmR)} position={[0, -RIG.forearm / 2, 0]} castShadow>
          <meshStandardMaterial color={sleeveSkin && side === 1 ? p.skin : p.coat} roughness={0.85} />
        </mesh>
        {has("watch") && side === -1 && (
          <mesh geometry={geo.box(0.03, 0.012, 0.045)} position={[0, -RIG.forearm + 0.05, 0]}>
            <meshStandardMaterial color={BRASS} metalness={0.9} roughness={0.3} />
          </mesh>
        )}
        <group position={[0, -RIG.forearm, 0]}>
          <mesh geometry={geo.sphere(RIG.handR, 12)}>
            <meshStandardMaterial color={p.skin} roughness={0.85} />
          </mesh>
          {holding}
        </group>
      </group>
    </group>
  );

  const leftHolds = has("newspaper") ? (
    <mesh geometry={geo.box(0.04, 0.04, 0.22)} position={[0, 0, 0.06]} rotation={[0, 0, 0.2]}>
      <meshStandardMaterial color="#d8d2c4" roughness={1} />
    </mesh>
  ) : has("phone") ? (
    <mesh geometry={geo.box(0.07, 0.14, 0.008)} position={[0, 0.06, 0.03]} rotation={[-0.5, 0, 0]}>
      <meshStandardMaterial color="#111" roughness={0.3} metalness={0.4} />
    </mesh>
  ) : null;

  return (
    <group>
      {/* Legs are outside the height scale so seated figures stay on the stool. */}
      {p.standing ? (
        <group>
          {[-1, 1].map((s) => (
            <group key={s} position={[s * 0.09, 0, 0]}>
              <mesh geometry={geo.capsule(RIG.thighR, RIG.thigh - 2 * RIG.thighR)} position={[0, 0.04 + RIG.shin + RIG.thigh / 2, 0]}>
                <meshStandardMaterial color="#2a2422" roughness={0.9} />
              </mesh>
              <mesh geometry={geo.cylinder(RIG.shinR, RIG.shinR * 0.9, RIG.shin)} position={[0, 0.04 + RIG.shin / 2, 0]}>
                <meshStandardMaterial color="#2a2422" roughness={0.9} />
              </mesh>
              <mesh geometry={geo.box(0.1, 0.05, 0.22)} position={[0, 0.025, 0.05]}>
                <meshStandardMaterial color={SHOE} roughness={0.6} />
              </mesh>
            </group>
          ))}
        </group>
      ) : (
        <group position={[0, RIG.seatY, 0]}>
          {[-1, 1].map((s) => (
            <group key={s} position={[s * 0.09, 0, 0]}>
              <mesh geometry={geo.capsule(RIG.thighR, RIG.thigh - 2 * RIG.thighR)} position={[0, 0.06, RIG.thigh / 2]} rotation={[Math.PI / 2, 0, 0]}>
                <meshStandardMaterial color="#2a2422" roughness={0.9} />
              </mesh>
              <mesh geometry={geo.cylinder(RIG.shinR, RIG.shinR * 0.9, 0.5)} position={[0, -0.25, RIG.thigh]}>
                <meshStandardMaterial color="#2a2422" roughness={0.9} />
              </mesh>
              <mesh geometry={geo.box(0.1, 0.05, 0.22)} position={[0, -0.5, RIG.thigh + 0.06]}>
                <meshStandardMaterial color={SHOE} roughness={0.6} />
              </mesh>
            </group>
          ))}
        </group>
      )}

      {/* Everything above the hips scales with height, pivoting at the hip top. */}
      <group ref={torso} position={[0, f.hipTop, 0]} scale={f.scale}>
        <mesh geometry={geo.box(RIG.hipW, RIG.hipH, RIG.hipD)} position={[0, -RIG.hipH / 2, 0.02]} onClick={onClick} castShadow>
          <meshStandardMaterial color="#2a2422" roughness={0.9} />
        </mesh>
        <mesh geometry={geo.capsule(r, torsoLen)} position={[0, RIG.torsoTotal / 2, 0]} onClick={onClick} castShadow>
          <meshStandardMaterial color={p.coat} roughness={0.85} />
        </mesh>
        {has("brooch") && (
          <mesh geometry={geo.sphere(0.012, 10)} position={[-0.07, localShoulderY - 0.04, r - 0.005]}>
            <meshStandardMaterial color={BRASS} metalness={0.9} roughness={0.3} />
          </mesh>
        )}
        {has("lanyard") && (
          <group>
            <mesh geometry={geo.box(0.01, 0.24, 0.004)} position={[0.03, localShoulderY - 0.1, r - 0.004]} rotation={[0, 0, 0.12]}>
              <meshStandardMaterial color="#1a4a7a" roughness={0.9} />
            </mesh>
            <mesh geometry={geo.box(0.06, 0.08, 0.004)} position={[0.045, localShoulderY - 0.26, r - 0.002]}>
              <meshStandardMaterial color="#f0ead8" roughness={0.9} />
            </mesh>
          </group>
        )}
        {arm(-1, lSh, lEl, leftHolds)}
        {arm(1, rSh, rEl, p.rightHand)}
        {/* Neck, collar accessories, head */}
        <mesh geometry={geo.cylinder(RIG.neckR, RIG.neckR, RIG.neckH + 0.02)} position={[0, localNeckY + RIG.neckH / 2 - 0.01, 0]}>
          <meshStandardMaterial color={p.skin} roughness={0.85} />
        </mesh>
        {has("scarf") && (
          <mesh geometry={geo.torus(0.075, 0.03)} position={[0, localNeckY - 0.045, 0.02]} rotation={[Math.PI / 2 + 0.2, 0, 0]} scale={[1.15, 1, 1]}>
            <meshStandardMaterial color="#b8413a" roughness={0.95} />
          </mesh>
        )}
        {has("headphones") && (
          <mesh geometry={geo.torus(0.1, 0.014)} position={[0, localNeckY - 0.02, 0.02]} rotation={[Math.PI / 2 + 0.3, 0, 0]}>
            <meshStandardMaterial color="#222" roughness={0.5} />
          </mesh>
        )}
        {has("pearls") &&
          Array.from({ length: 7 }, (_, i) => {
            const a = Math.PI * (0.2 + (i / 6) * 0.6);
            return (
              <mesh key={i} geometry={geo.sphere(0.008, 8)} position={[Math.cos(a) * 0.075, localNeckY - 0.03 - Math.sin(a) * 0.03, Math.sin(a) * 0.075 + r - 0.06]}>
                <meshStandardMaterial color="#f3ecdd" roughness={0.3} />
              </mesh>
            );
          })}
        <group ref={head} position={[0, localHeadY, 0]}>
          <group onClick={onClick}>{p.children}</group>
          {has("hoops") &&
            [-1, 1].map((s) => (
              <mesh key={s} geometry={geo.torus(0.015, 0.002)} position={[s * 0.108, -0.03, 0]} rotation={[0, Math.PI / 2, 0]}>
                <meshStandardMaterial color={BRASS} metalness={0.9} roughness={0.3} />
              </mesh>
            ))}
          <HatMesh hat={p.hat} color={p.hatColor} />
        </group>
      </group>

      {/* Props that live off the body. */}
      {has("stick") && (
        <mesh geometry={geo.cylinder(0.012, 0.014, 0.9)} position={[0.32, 0.45, 0.2]} rotation={[0.1, 0, -0.12]}>
          <meshStandardMaterial color="#3a2416" roughness={0.6} />
        </mesh>
      )}
      {has("handbag") && (
        <mesh geometry={geo.box(0.18, 0.12, 0.07)} position={[-0.28, 1.16, 0.5]} rotation={[0, 0.3, 0]}>
          <meshStandardMaterial color="#3a1a14" roughness={0.6} />
        </mesh>
      )}
    </group>
  );
}

function HatMesh({ hat, color }: { readonly hat: Hat; readonly color: string }): React.JSX.Element | null {
  const r = RIG.headR;
  if (hat === "flatcap") {
    return (
      <group position={[0, r * RIG.headScaleY - 0.035, 0]}>
        <mesh geometry={geo.hemisphere(r + 0.012)} scale={[1, 0.45, 1.05]}>
          <meshStandardMaterial color={color} roughness={0.95} />
        </mesh>
        <mesh geometry={geo.box(0.16, 0.012, 0.09)} position={[0, 0.0, r + 0.02]} rotation={[0.15, 0, 0]}>
          <meshStandardMaterial color={color} roughness={0.95} />
        </mesh>
      </group>
    );
  }
  if (hat === "beanie") {
    return (
      <group position={[0, r * RIG.headScaleY - 0.07, 0]}>
        <mesh geometry={geo.hemisphere(r + 0.014)} scale={[1, 0.95, 1]}>
          <meshStandardMaterial color={color} roughness={0.98} />
        </mesh>
        <mesh geometry={geo.torus(r + 0.012, 0.014)} rotation={[Math.PI / 2, 0, 0]}>
          <meshStandardMaterial color={color} roughness={0.98} />
        </mesh>
      </group>
    );
  }
  return null;
}

export { POSES };
