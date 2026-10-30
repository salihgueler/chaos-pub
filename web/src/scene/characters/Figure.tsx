import { useEffect, useRef, useState, type ReactNode } from "react";
import { useFrame, type ThreeEvent } from "@react-three/fiber";
import type { Group } from "three";
import type { Drink, Hat, PatronReaction } from "@chaos-pub/shared";
import { frame, geo, lerpTo, POSES, RIG, type ArmPose, type BodyPose, type Build } from "./rig";
import type { Prop } from "./archetypes";
import { Glass } from "./Glass";
import { PALETTE } from "../theme";

/** Palms up, elbows bent, arms a little out: the shrug. */
const SHRUG_ARM: ArmPose = { shoulderX: -0.3, shoulderZ: -0.45, elbowX: -1.9 };
/** The wrong glass held out at arm's length toward the bartender. */
const HOLD_OUT_ARM: ArmPose = { shoulderX: -1.35, shoulderZ: 0.1, elbowX: -0.35 };

/** Where the head turns: a yaw/pitch in radians, or a slow seeded wander around the room. */
export type Gaze = { readonly yaw: number; readonly pitch: number } | "wander";

/** Right arm when the glass is at the mouth (solved for the rig lengths in docs/character-design.md). */
const SIP_ARM: ArmPose = { shoulderX: -1.8, shoulderZ: 0.8, elbowX: -1.7 };
/** Right arm reaching the glass where it stands on the bar. */
const REACH_ARM: ArmPose = { shoulderX: -0.75, shoulderZ: 0.25, elbowX: -0.95 };
/** Where the glass stands on the bar, in figure space (bar top is at world 1.165). */
const GLASS_SPOT: readonly [number, number, number] = [0.16, 1.165, 0.46];

type SipPhase = "none" | "reach" | "lift" | "hold" | "lower";
const SIP_TIMES: Readonly<Record<Exclude<SipPhase, "none">, number>> = { reach: 0.35, lift: 0.5, hold: 0.7, lower: 0.5 };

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
  /** Head direction (character design 6.4). */
  readonly gaze?: Gaze;
  /** The drink in front of this figure, or null. A change to a non-null value plays the first sip. */
  readonly drink?: Drink | null;
  /** Changes whenever a fresh glass lands; the figure drinks from it (level back to full). */
  readonly drinkKey?: number | null;
  /** Bartender dressing (character design section 8). */
  readonly vest?: string;
  readonly rolledSleeves?: boolean;
  readonly towel?: "shoulder" | "elbow" | "none";
  readonly shirtTail?: boolean;
  /** Right arm override from the owner (bartender actions); wins over the mood pose, loses to a sip. */
  readonly rightArm?: ArmPose;
  readonly leftArm?: ArmPose;
  /** What the left hand holds (overrides the archetype prop in that hand). */
  readonly leftHand?: ReactNode;
  /** A chaos reaction in progress, with its age in seconds (character design 6.5). */
  readonly reaction?: { readonly kind: PatronReaction; readonly age: number } | null;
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
  const sip = useRef<{ phase: SipPhase; t: number; nextAt: number; level: number }>({ phase: "none", t: 0, nextAt: 0, level: 1 });
  const [inHand, setInHand] = useState(false);
  const [level, setLevel] = useState(1);
  const drink = p.drink ?? null;

  // A fresh glass: full again, and the first sip follows shortly.
  useEffect(() => {
    if (drink === null) {
      sip.current = { phase: "none", t: 0, nextAt: 0, level: 1 };
      setInHand(false);
      return;
    }
    sip.current = { phase: "none", t: 0, nextAt: -1, level: 1 }; // -1: sip as soon as the frame loop runs
    setLevel(1);
  }, [drink, p.drinkKey]);

  useFrame(({ clock }, dt) => {
    const t = clock.elapsedTime + phase;
    const k = 5;
    const breathe = p.still ? 0 : Math.sin(t * 1.3) * 0.012;
    const shift = p.still ? 0 : Math.sin(t * 0.45) * 0.02;

    // Reaction overrides (character design 6.5). Age comes from the server, so a reconnect
    // never replays an old beat; the shapes here are short and ease back through the lerps.
    const rx = p.reaction ?? null;
    const age = rx?.age ?? 99;
    let lean = p.pose.lean;
    let rock = shift;
    let headPitchOverride: number | null = null;
    let headTilt = p.pose.headTilt;
    let armOverride: { left?: ArmPose; right?: ArmPose } = {};
    if (rx) {
      switch (rx.kind) {
        case "flinch":
          if (age < 0.45) lean = -0.14;
          break;
        case "laugh":
          if (age < 1.6) rock = Math.sin(clock.elapsedTime * 9) * 0.05;
          break;
        case "leanBack":
          if (age < 0.8) lean = -0.16;
          break;
        case "gasp":
          if (age < 1.2) headPitchOverride = -0.08;
          break;
        case "shrug":
          if (age < 0.9) {
            armOverride = { left: SHRUG_ARM, right: SHRUG_ARM };
            headTilt = 0.12;
          }
          break;
        case "wrongDrink":
          if (age < 1.6) {
            armOverride = { right: HOLD_OUT_ARM };
            headTilt = -0.16;
          }
          break;
        case "stare":
          break;
      }
    }

    if (torso.current) {
      torso.current.rotation.x = lerpTo(torso.current.rotation.x, lean, dt, rx ? 9 : k);
      torso.current.rotation.z = lerpTo(torso.current.rotation.z, rock, dt, rx ? 10 : 2);
      torso.current.position.y = f.hipTop + breathe;
    }

    // Sip state machine (character design 6.2).
    const sp = sip.current;
    if (drink !== null && !p.standing) {
      if (sp.phase === "none") {
        if (sp.nextAt < 0) sp.nextAt = clock.elapsedTime + 0.6;
        if (clock.elapsedTime >= sp.nextAt && sp.level > 0.05) {
          sp.phase = "reach";
          sp.t = 0;
        }
      } else {
        sp.t += dt;
        const limit = SIP_TIMES[sp.phase];
        if (sp.t >= limit) {
          sp.t = 0;
          if (sp.phase === "reach") {
            sp.phase = "lift";
            setInHand(true);
          } else if (sp.phase === "lift") sp.phase = "hold";
          else if (sp.phase === "hold") {
            sp.phase = "lower";
            sp.level = Math.max(0, sp.level - 1 / 3);
            setLevel(sp.level);
          } else {
            sp.phase = "none";
            setInHand(false);
            sp.nextAt = clock.elapsedTime + 14 + ((Math.sin(t * 7.3) + 1) / 2) * 16; // 14 to 30 s
          }
        }
      }
    }
    const rightTarget: ArmPose = sp.phase === "reach" || sp.phase === "lower" ? REACH_ARM : sp.phase === "lift" || sp.phase === "hold" ? SIP_ARM : (armOverride.right ?? p.rightArm ?? p.pose.right);
    const leftTarget: ArmPose = armOverride.left ?? p.leftArm ?? p.pose.left;
    const armK = sp.phase === "none" && !armOverride.left && !armOverride.right ? k : 7;

    // Head: gaze yaw and pitch, plus the pose tilt; the mouth tips back a little at the top of a sip.
    if (head.current) {
      let yaw = 0;
      let pitch = 0;
      if (p.gaze === "wander" || p.gaze === undefined) {
        const step = Math.floor(t / 5.5);
        yaw = Math.sin(step * 2.39 + phase) * 0.5;
        pitch = Math.sin(step * 1.7) * 0.08;
      } else {
        yaw = p.gaze.yaw;
        pitch = p.gaze.pitch;
      }
      if (sp.phase === "hold") pitch = -0.25;
      if (headPitchOverride !== null) pitch = headPitchOverride;
      head.current.rotation.y = lerpTo(head.current.rotation.y, Math.max(-0.7, Math.min(0.7, yaw)), dt, 3);
      head.current.rotation.x = lerpTo(head.current.rotation.x, pitch, dt, 3);
      head.current.rotation.z = lerpTo(head.current.rotation.z, headTilt, dt, k);
    }

    const arms: [Group | null, Group | null, ArmPose, number, number][] = [
      [lSh.current, lEl.current, leftTarget, -1, k],
      [rSh.current, rEl.current, rightTarget, 1, armK],
    ];
    for (const [sh, el, pose, side, kk] of arms) {
      if (!sh || !el) continue;
      sh.rotation.x = lerpTo(sh.rotation.x, pose.shoulderX, dt, kk);
      sh.rotation.z = lerpTo(sh.rotation.z, -side * pose.shoulderZ, dt, kk);
      el.rotation.x = lerpTo(el.rotation.x, pose.elbowX, dt, kk);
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
  const rolled = p.rolledSleeves ?? false;
  const towel = p.towel ?? "none";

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
          <meshStandardMaterial color={rolled || (sleeveSkin && side === 1) ? p.skin : p.coat} roughness={0.85} />
        </mesh>
        {rolled && (
          <mesh geometry={geo.cylinder(RIG.forearmR + 0.012, RIG.forearmR + 0.012, 0.05, 10)} position={[0, -0.02, 0]}>
            <meshStandardMaterial color={p.coat} roughness={0.9} />
          </mesh>
        )}
        {towel === "elbow" && side === -1 && (
          <mesh geometry={geo.box(0.1, 0.26, 0.04)} position={[-0.04, -0.1, 0]} rotation={[0, 0, 0.15]}>
            <meshStandardMaterial color="#d9d2c0" roughness={1} />
          </mesh>
        )}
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

  const leftHolds = p.leftHand ?? (has("newspaper") ? (
    <mesh geometry={geo.box(0.04, 0.04, 0.22)} position={[0, 0, 0.06]} rotation={[0, 0, 0.2]}>
      <meshStandardMaterial color="#d8d2c4" roughness={1} />
    </mesh>
  ) : has("phone") ? (
    <mesh geometry={geo.box(0.07, 0.14, 0.008)} position={[0, 0.06, 0.03]} rotation={[-0.5, 0, 0]}>
      <meshStandardMaterial color="#111" roughness={0.3} metalness={0.4} />
    </mesh>
  ) : null);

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
        {p.vest && (
          <group>
            <mesh geometry={geo.cylinder(r + 0.012, r + 0.02, RIG.torsoTotal - 0.18, 16)} position={[0, (RIG.torsoTotal - 0.18) / 2 + 0.02, 0]} castShadow>
              <meshStandardMaterial color={p.vest} roughness={0.75} />
            </mesh>
            {/* Back V and a brass buckle at the waist. */}
            <mesh geometry={geo.box(0.05, 0.1, 0.02)} position={[0, RIG.torsoTotal - 0.2, -r - 0.004]} rotation={[0, 0, Math.PI / 4]}>
              <meshStandardMaterial color={p.coat} roughness={0.9} />
            </mesh>
            <mesh geometry={geo.box(0.03, 0.02, 0.01)} position={[0, 0.08, -r - 0.012]}>
              <meshStandardMaterial color={BRASS} metalness={0.9} roughness={0.3} />
            </mesh>
          </group>
        )}
        {p.shirtTail && (
          <mesh geometry={geo.box(0.12, 0.08, 0.02)} position={[0.04, -0.02, -r + 0.01]} rotation={[0.2, 0, 0.1]}>
            <meshStandardMaterial color={p.coat} roughness={0.95} />
          </mesh>
        )}
        {towel === "shoulder" && (
          <group position={[-shoulderX + 0.01, localShoulderY + 0.04, 0]}>
            <mesh geometry={geo.box(0.1, 0.03, 0.14)}>
              <meshStandardMaterial color="#d9d2c0" roughness={1} />
            </mesh>
            <mesh geometry={geo.box(0.1, 0.22, 0.03)} position={[0, -0.11, -0.07]} rotation={[-0.15, 0, 0]}>
              <meshStandardMaterial color="#d9d2c0" roughness={1} />
            </mesh>
            <mesh geometry={geo.box(0.1, 0.14, 0.03)} position={[0, -0.07, 0.07]} rotation={[0.15, 0, 0]}>
              <meshStandardMaterial color="#d9d2c0" roughness={1} />
            </mesh>
          </group>
        )}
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
        {arm(1, rSh, rEl, drink !== null && inHand ? (
          <group position={[0, -0.03, 0.03]} rotation={[0.15, 0, 0]}>
            <Glass drink={drink} level={level} />
          </group>
        ) : p.rightHand)}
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

      {/* The glass on the bar between sips. */}
      {drink !== null && !inHand && !p.standing && (
        <group position={[GLASS_SPOT[0], GLASS_SPOT[1], GLASS_SPOT[2]]}>
          <Glass drink={drink} level={level} />
        </group>
      )}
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
