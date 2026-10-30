import { useEffect, useRef, useState } from "react";
import type { Drink, PatronReaction } from "@chaos-pub/shared";
import type { ArmPose, BodyPose } from "./rig";

/** Where the head turns: a yaw/pitch in radians, or a slow seeded wander around the room. */
export type Gaze = { readonly yaw: number; readonly pitch: number } | "wander";

/** Right arm when the glass is at the mouth (solved for the rig lengths in docs/character-design.md). */
export const SIP_ARM: ArmPose = { shoulderX: -0.75, shoulderZ: -0.55, elbowX: -2.5 }; // forearm folds up so the glass meets the mouth
/** Right arm reaching the glass where it stands on the bar. */
export const REACH_ARM: ArmPose = { shoulderX: -0.75, shoulderZ: 0.25, elbowX: -0.95 };
/** Palms up, elbows bent, arms a little out: the shrug. */
export const SHRUG_ARM: ArmPose = { shoulderX: -0.3, shoulderZ: -0.45, elbowX: -1.9 };
/** The wrong glass held out at arm's length toward the bartender. */
export const HOLD_OUT_ARM: ArmPose = { shoulderX: -1.35, shoulderZ: 0.1, elbowX: -0.35 };

type SipPhase = "none" | "reach" | "lift" | "hold" | "lower";
const SIP_TIMES: Readonly<Record<Exclude<SipPhase, "none">, number>> = { reach: 0.35, lift: 0.5, hold: 0.7, lower: 0.5 };

export interface DriverInput {
  readonly pose: BodyPose;
  readonly standing: boolean;
  readonly still: boolean;
  readonly gaze: Gaze | undefined;
  readonly drink: Drink | null;
  readonly drinkKey: number | null | undefined;
  readonly reaction: { readonly kind: PatronReaction; readonly age: number } | null;
  readonly rightArm: ArmPose | undefined;
  readonly leftArm: ArmPose | undefined;
  readonly phase: number;
}

/** What a body should be doing this frame; the figure maps it onto its own bones. */
export interface PoseTargets {
  lean: number;
  rock: number;
  breathe: number;
  headYaw: number;
  headPitch: number;
  headTilt: number;
  left: ArmPose;
  right: ArmPose;
  /** Lerp rate for arms (higher during sips and reactions). */
  armK: number;
  bodyK: number;
  sipping: boolean;
}

/**
 * Runs the sip state machine, the reaction beats and the gaze, and writes the
 * frame's targets into a ref. Call `step(clockSeconds, dt)` from the owner's
 * useFrame. `inHand` and `level` are React state because they change what is
 * rendered (the glass moves between the bar and the hand).
 */
export function usePoseDriver(input: DriverInput): { readonly targets: React.RefObject<PoseTargets>; readonly step: (t: number, dt: number) => void; readonly inHand: boolean; readonly level: number } {
  const targets = useRef<PoseTargets>({
    lean: 0, rock: 0, breathe: 0, headYaw: 0, headPitch: 0, headTilt: 0,
    left: input.pose.left, right: input.pose.right, armK: 5, bodyK: 5, sipping: false,
  });
  const sip = useRef<{ phase: SipPhase; t: number; nextAt: number; level: number }>({ phase: "none", t: 0, nextAt: 0, level: 1 });
  const [inHand, setInHand] = useState(false);
  const [level, setLevel] = useState(1);
  const latest = useRef(input);
  latest.current = input;

  // A fresh glass: full again, and the first sip follows shortly.
  useEffect(() => {
    if (input.drink === null) {
      sip.current = { phase: "none", t: 0, nextAt: 0, level: 1 };
      setInHand(false);
      return;
    }
    sip.current = { phase: "none", t: 0, nextAt: -1, level: 1 }; // -1: sip as soon as the frame loop runs
    setLevel(1);
  }, [input.drink, input.drinkKey]);

  const step = (clock: number, dt: number): void => {
    const p = latest.current;
    const t = clock + p.phase;
    const k = 5;
    const out = targets.current;
    out.breathe = p.still ? 0 : Math.sin(t * 1.3) * 0.012;
    const shift = p.still ? 0 : Math.sin(t * 0.45) * 0.02;

    // Reaction overrides (character design 6.5). Age comes from the server, so a reconnect
    // never replays an old beat; the shapes here are short and ease back through the lerps.
    const rx = p.reaction;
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
          if (age < 1.6) rock = Math.sin(clock * 9) * 0.05;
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
    out.lean = lean;
    out.rock = rock;
    out.bodyK = rx ? 9 : k;

    // Sip state machine (character design 6.2).
    const sp = sip.current;
    if (p.drink !== null && !p.standing) {
      if (sp.phase === "none") {
        if (sp.nextAt < 0) sp.nextAt = clock + 0.6;
        if (clock >= sp.nextAt && sp.level > 0.05) {
          sp.phase = "reach";
          sp.t = 0;
        }
      } else {
        sp.t += dt;
        if (sp.t >= SIP_TIMES[sp.phase]) {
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
            sp.nextAt = clock + 14 + ((Math.sin(t * 7.3) + 1) / 2) * 16; // 14 to 30 s
          }
        }
      }
    }
    out.sipping = sp.phase !== "none";
    out.right = sp.phase === "reach" || sp.phase === "lower" ? REACH_ARM : sp.phase === "lift" || sp.phase === "hold" ? SIP_ARM : (armOverride.right ?? p.rightArm ?? p.pose.right);
    out.left = armOverride.left ?? p.leftArm ?? p.pose.left;
    out.armK = sp.phase === "none" && !armOverride.left && !armOverride.right ? k : 7;

    // Gaze (character design 6.4): the mouth tips back a little at the top of a sip.
    let yaw = 0;
    let pitch = 0;
    if (p.gaze === "wander" || p.gaze === undefined) {
      const stepIdx = Math.floor(t / 5.5);
      yaw = Math.sin(stepIdx * 2.39 + p.phase) * 0.5;
      pitch = Math.sin(stepIdx * 1.7) * 0.08;
    } else {
      yaw = p.gaze.yaw;
      pitch = p.gaze.pitch;
    }
    if (sp.phase === "hold") pitch = -0.25;
    if (headPitchOverride !== null) pitch = headPitchOverride;
    out.headYaw = Math.max(-0.7, Math.min(0.7, yaw));
    out.headPitch = pitch;
    out.headTilt = headTilt;
  };

  return { targets, step, inHand, level };
}

/**
 * Direction vectors for an arm pose in figure space (+z forward, +x right, +y up),
 * matching the primitive rig's rotations: shoulderX pitches the arm forward,
 * shoulderZ rolls it inward, elbowX bends the forearm forward.
 */
export function armDirections(pose: ArmPose, side: -1 | 1): { upper: [number, number, number]; fore: [number, number, number] } {
  const a = -side * pose.shoulderZ;
  const rz = (v: [number, number, number], ang: number): [number, number, number] => [v[0] * Math.cos(ang) - v[1] * Math.sin(ang), v[0] * Math.sin(ang) + v[1] * Math.cos(ang), v[2]];
  const rx = (v: [number, number, number], ang: number): [number, number, number] => [v[0], v[1] * Math.cos(ang) - v[2] * Math.sin(ang), v[1] * Math.sin(ang) + v[2] * Math.cos(ang)];
  const down: [number, number, number] = [0, -1, 0];
  const upper = rx(rz(down, a), pose.shoulderX);
  const fore = rx(rz(rx(down, pose.elbowX), a), pose.shoulderX);
  return { upper, fore };
}
