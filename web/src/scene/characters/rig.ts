import * as THREE from "three";

/**
 * Shared character rig (docs/character-design.md section 3). Everything is a
 * primitive; geometries are cached by their argument tuple so five patrons share
 * one sphere per radius.
 */

const cache = new Map<string, THREE.BufferGeometry>();

function cached<T extends THREE.BufferGeometry>(key: string, make: () => T): T {
  const hit = cache.get(key);
  if (hit) return hit as T;
  const g = make();
  cache.set(key, g);
  return g;
}

export const geo = {
  sphere: (r: number, seg = 16): THREE.SphereGeometry => cached(`s${r}:${seg}`, () => new THREE.SphereGeometry(r, seg, Math.max(8, seg - 4))),
  capsule: (r: number, len: number): THREE.CapsuleGeometry => cached(`c${r}:${len}`, () => new THREE.CapsuleGeometry(r, len, 4, 12)),
  cylinder: (rt: number, rb: number, h: number, seg = 12): THREE.CylinderGeometry => cached(`y${rt}:${rb}:${h}:${seg}`, () => new THREE.CylinderGeometry(rt, rb, h, seg)),
  box: (w: number, h: number, d: number): THREE.BoxGeometry => cached(`b${w}:${h}:${d}`, () => new THREE.BoxGeometry(w, h, d)),
  torus: (r: number, t: number, arc = Math.PI * 2): THREE.TorusGeometry => cached(`t${r}:${t}:${arc}`, () => new THREE.TorusGeometry(r, t, 8, 24, arc)),
  hemisphere: (r: number): THREE.SphereGeometry => cached(`h${r}`, () => new THREE.SphereGeometry(r, 16, 10, 0, Math.PI * 2, 0, Math.PI / 2)),
};

/** Body measurements for one figure, in metres, before the height scale. */
export interface Build {
  readonly torsoR: number; // 0.16 to 0.19
  readonly height: number; // standing, 1.62 to 1.78; 1.72 is scale 1
}

export const RIG = {
  seatY: 0.76,
  hipH: 0.2,
  hipW: 0.34,
  hipD: 0.26,
  torsoTotal: 0.54,
  shoulderR: 0.055,
  neckR: 0.035,
  neckH: 0.05,
  headR: 0.11,
  headScaleY: 1.12,
  upperArm: 0.24,
  upperArmR: 0.04,
  forearm: 0.22,
  forearmR: 0.035,
  handR: 0.045,
  thigh: 0.38,
  thighR: 0.07,
  shin: 0.4,
  shinR: 0.05,
} as const;

/** Where the parts sit for a seated or standing figure; y values from the floor. */
export function frame(build: Build, standing: boolean): { hipTop: number; torsoCentre: number; shoulderY: number; neckY: number; headY: number; scale: number } {
  const hipTop = standing ? 0.04 + RIG.shin + RIG.thigh : RIG.seatY + RIG.hipH;
  const torsoCentre = hipTop + RIG.torsoTotal / 2;
  const shoulderY = hipTop + RIG.torsoTotal - build.torsoR;
  const neckY = hipTop + RIG.torsoTotal;
  const headY = neckY + RIG.neckH + RIG.headR * RIG.headScaleY;
  return { hipTop, torsoCentre, shoulderY, neckY, headY, scale: build.height / 1.72 };
}

/**
 * Arm pose: rotations at the shoulder (x forward raise, negative = forward; z out
 * to the side) and the elbow (x bend, negative = forearm forward).
 */
export interface ArmPose {
  readonly shoulderX: number;
  readonly shoulderZ: number;
  readonly elbowX: number;
}

export interface BodyPose {
  readonly lean: number; // torso pitch, positive = toward the bar
  readonly headTilt: number; // head roll
  readonly left: ArmPose;
  readonly right: ArmPose;
}

/** `z` for the left arm is mirrored by the rig; write both arms as if they were the right one. */
export const POSES: Readonly<Record<"waiting" | "content" | "impatient" | "leaving" | "wave", BodyPose>> = {
  waiting: { lean: 0.04, headTilt: 0, left: { shoulderX: -0.55, shoulderZ: 0.12, elbowX: -1.05 }, right: { shoulderX: -0.55, shoulderZ: 0.12, elbowX: -1.05 } },
  content: { lean: 0.2, headTilt: 0.05, left: { shoulderX: -0.95, shoulderZ: 0.2, elbowX: -1.5 }, right: { shoulderX: -0.75, shoulderZ: 0.1, elbowX: -1.9 } },
  impatient: { lean: -0.04, headTilt: -0.1, left: { shoulderX: -0.5, shoulderZ: 0.3, elbowX: -1.7 }, right: { shoulderX: -0.5, shoulderZ: 0.3, elbowX: -1.7 } }, // elbows on the bar, hands at chin height
  leaving: { lean: 0, headTilt: 0, left: { shoulderX: 0.05, shoulderZ: 0.08, elbowX: -0.2 }, right: { shoulderX: 0.05, shoulderZ: 0.08, elbowX: -0.2 } },
  wave: { lean: 0, headTilt: 0.08, left: { shoulderX: 0.05, shoulderZ: 0.08, elbowX: -0.2 }, right: { shoulderX: -2.6, shoulderZ: 0.5, elbowX: -0.6 } },
};

export function lerpTo(current: number, target: number, dt: number, k: number): number {
  return current + (target - current) * Math.min(1, dt * k);
}

/** lerpTo for angles: it always takes the shorter way, so the jump in atan2 at plus or minus pi never spins a figure round. */
export function lerpAngle(current: number, target: number, dt: number, k: number): number {
  const d = Math.atan2(Math.sin(target - current), Math.cos(target - current));
  return current + d * Math.min(1, dt * k);
}
