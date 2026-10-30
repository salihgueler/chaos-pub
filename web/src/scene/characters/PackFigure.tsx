import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { createPortal, useFrame, type ThreeEvent } from "@react-three/fiber";
import { useGLTF } from "@react-three/drei";
import * as THREE from "three";
import { SkeletonUtils } from "three/examples/jsm/Addons.js";
import type { Drink, Hat, PatronReaction } from "@chaos-pub/shared";
import type { ArmPose, BodyPose } from "./rig";
import { geo } from "./rig";
import type { Prop } from "./archetypes";
import { ALL_OUTFIT_FILES, type Outfit } from "./outfits";
import { armDirections, usePoseDriver, type Gaze } from "./poseDriver";
import { Glass } from "./Glass";

const MODELS = "/models/quaternius/";
/** Where the glass stands on the bar, in figure space (bar top is at world 1.165). */
const GLASS_SPOT: readonly [number, number, number] = [0.16, 1.165, 0.46];
/** Seated pose on top of the clip: thighs forward, shins down (degrees, bone-local). */
/** GLTFLoader strips dots from node names (`UpperArm.L` loads as `UpperArmL`), so bones are looked up by the sanitised name. */
function findBone(root: THREE.Object3D, name: string): THREE.Bone | null {
  const o = root.getObjectByName(name.replace(/\./g, ""));
  return o instanceof THREE.Bone ? o : null;
}

const SEATED_LEGS: readonly (readonly [string, number])[] = [["UpperLeg.L", -85], ["UpperLeg.R", -85], ["LowerLeg.L", 80], ["LowerLeg.R", 80]];
const Y = new THREE.Vector3(0, 1, 0);

export interface PackFigureProps {
  readonly outfit: Outfit;
  readonly height: number;
  readonly standing: boolean;
  readonly pose: BodyPose;
  readonly hat: Hat;
  readonly hatColor: string;
  readonly props: readonly Prop[];
  readonly still?: boolean;
  readonly gaze?: Gaze;
  readonly drink?: Drink | null;
  readonly drinkKey?: number | null;
  readonly reaction?: { readonly kind: PatronReaction; readonly age: number } | null;
  readonly rightArm?: ArmPose;
  readonly leftArm?: ArmPose;
  readonly rightHand?: ReactNode;
  readonly leftHand?: ReactNode;
  /** Bartender: towel on the left shoulder or slipped to the elbow. */
  readonly towel?: "shoulder" | "elbow" | "none";
  /** Play the walk clip instead of idle. */
  readonly walking?: boolean;
  readonly onClick?: (e: ThreeEvent<MouseEvent>) => void;
  readonly phase?: number;
}

interface ArmBone {
  readonly bone: THREE.Bone;
  readonly restQ: THREE.Quaternion; // model space
  readonly restDir: THREE.Vector3; // model space, along the bone
  readonly cur: THREE.Quaternion; // eased local rotation
}

/**
 * A character from the Quaternius modular packs (CC0). The pack has idle, walk,
 * wave and hit clips but nothing seated or drinking, so Idle_Neutral runs for
 * breathing and the spine, head, arms and (seated) legs are posed on top of it
 * every frame from the shared pose driver. Arm poses are the same ArmPose values
 * the primitive rig used: their direction vectors are aimed onto the real bones.
 */
export function PackFigure(p: PackFigureProps): React.JSX.Element {
  const { scene, animations } = useGLTF(MODELS + p.outfit.file);
  const scale = p.height / p.outfit.modelHeight;
  const phase = p.phase ?? 0;

  // One skeleton and one set of materials per instance; retint and hide by material name.
  const modelAndRest = useMemo(() => {
    const m = SkeletonUtils.clone(scene);
    for (const name of p.outfit.dropNodes ?? []) m.getObjectByName(name)?.removeFromParent();
    const cache = new Map<string, THREE.Material>();
    m.traverse((o) => {
      if (!(o instanceof THREE.Mesh)) return;
      o.castShadow = true;
      o.frustumCulled = false; // bones move the geometry far from the bind-pose bounds
      const mats = Array.isArray(o.material) ? o.material : [o.material];
      const out = mats.map((mat) => {
        const hit = cache.get(mat.name);
        if (hit) return hit;
        const c = (mat as THREE.MeshStandardMaterial).clone();
        const tint = p.outfit.tint[mat.name];
        if (tint) c.color.set(tint);
        if (p.outfit.hide?.includes(mat.name)) c.visible = false;
        c.roughness = 0.8;
        c.metalness = 0;
        cache.set(mat.name, c);
        return c;
      });
      o.material = out.length === 1 ? (out[0] as THREE.Material) : out;
    });
    m.updateMatrixWorld(true);
    // Rest-pose frames in model space, captured before any clip runs and before the model is placed.
    const arms = new Map<string, ArmBone>();
    for (const name of ["UpperArm.L", "LowerArm.L", "UpperArm.R", "LowerArm.R"]) {
      const bone = findBone(m, name);
      if (!bone) continue;
      const restQ = bone.getWorldQuaternion(new THREE.Quaternion());
      arms.set(name, { bone, restQ, restDir: Y.clone().applyQuaternion(restQ).normalize(), cur: bone.quaternion.clone() });
    }
    return { m, arms };
  }, [scene, p.outfit]);
  const model = modelAndRest.m;

  const mixer = useMemo(() => new THREE.AnimationMixer(model), [model]);
  const bones = useRef<{ arms: Map<string, ArmBone>; head: THREE.Bone | null; abdomen: THREE.Bone | null; legs: Map<THREE.Bone, THREE.Quaternion>; clipBase: Map<THREE.Bone, THREE.Quaternion>; wristL: THREE.Bone | null; wristR: THREE.Bone | null; shoulderL: THREE.Bone | null; /* rig-left = skeleton .R */ neck: THREE.Bone | null }>({
    arms: new Map(), head: null, abdomen: null, legs: new Map(), clipBase: new Map(), wristL: null, wristR: null, shoulderL: null, neck: null,
  });
  const eased = useRef({ lean: 0, rock: 0, yaw: 0, pitch: 0, tilt: 0 });
  const handR = useRef<THREE.Group>(null); // the rig's right hand: the .L wrist
  const handL = useRef<THREE.Group>(null); // the rig's left hand: the .R wrist
  const towelRef = useRef<THREE.Group>(null); // on the rig's left shoulder, kept in figure space
  const [, setReady] = useState(0);
  const actions = useRef<{ idle: THREE.AnimationAction | null; walk: THREE.AnimationAction | null }>({ idle: null, walk: null });

  // Capture rest-pose bone frames (model space) once per model, before any clip runs.
  useEffect(() => {
    const b = bones.current;
    b.arms = modelAndRest.arms;
    const get = (n: string): THREE.Bone | null => findBone(model, n);
    b.head = get("Head");
    b.abdomen = get("Abdomen");
    b.wristL = get("Wrist.L");
    b.wristR = get("Wrist.R");
    b.shoulderL = get("Shoulder.R"); // the rig's left shoulder
    b.neck = get("Neck");
    b.legs.clear();
    for (const [name, deg] of SEATED_LEGS) {
      const bone = get(name);
      if (bone) b.legs.set(bone, new THREE.Quaternion().setFromEuler(new THREE.Euler(THREE.MathUtils.degToRad(deg), 0, 0)));
    }
    // Bones whose clip value gets an extra rotation multiplied on each frame. The mixer only rewrites a
    // bone when its track value changes, and Idle_Neutral's Abdomen track is constant, so the clip value
    // is restored by hand before each mixer update or the extra rotation would accumulate.
    b.clipBase.clear();
    for (const bone of [b.head, b.abdomen, ...b.legs.keys()]) if (bone) b.clipBase.set(bone, bone.quaternion.clone());
    const idleClip = THREE.AnimationClip.findByName(animations, "Idle_Neutral") ?? animations[0];
    const walkClip = THREE.AnimationClip.findByName(animations, "Walk");
    actions.current.idle = idleClip ? mixer.clipAction(idleClip) : null;
    actions.current.walk = walkClip ? mixer.clipAction(walkClip) : null;
    actions.current.idle?.play();
    if (actions.current.idle) actions.current.idle.time = phase % (idleClip?.duration ?? 1);
    setReady((n) => n + 1); // bones exist now: render the portals
    return () => {
      mixer.stopAllAction();
    };
  }, [model, modelAndRest, animations, mixer, phase]);

  // Walk / idle crossfade for the bartender.
  useEffect(() => {
    const { idle, walk } = actions.current;
    if (!idle || !walk) return;
    if (p.walking) {
      walk.reset().play();
      walk.crossFadeFrom(idle, 0.25, false);
    } else {
      idle.reset().play();
      idle.crossFadeFrom(walk, 0.25, false);
    }
  }, [p.walking]);

  const driver = usePoseDriver({
    pose: p.pose,
    standing: p.standing,
    still: p.still ?? false,
    gaze: p.gaze,
    drink: p.drink ?? null,
    drinkKey: p.drinkKey,
    reaction: p.reaction ?? null,
    rightArm: p.rightArm,
    leftArm: p.leftArm,
    phase,
  });

  const rootQ = useMemo(() => new THREE.Quaternion(), []);
  const tmpQ = useMemo(() => new THREE.Quaternion(), []);
  const tmpQ2 = useMemo(() => new THREE.Quaternion(), []);
  const tmpV = useMemo(() => new THREE.Vector3(), []);
  const tmpQ3 = useMemo(() => new THREE.Quaternion(), []);

  useFrame(({ clock }, dt) => {
    const b = bones.current;
    for (const [bone, q] of b.clipBase) bone.quaternion.copy(q);
    mixer.update(dt);
    for (const [bone, q] of b.clipBase) q.copy(bone.quaternion);
    driver.step(clock.elapsedTime, dt);
    const t = driver.targets.current;
    const e = eased.current;
    const lerp = (a: number, to: number, k: number): number => a + (to - a) * Math.min(1, dt * k);
    e.lean = lerp(e.lean, t.lean, t.bodyK);
    e.rock = lerp(e.rock, t.rock, t.bodyK === 5 ? 2 : 10);
    e.yaw = lerp(e.yaw, t.headYaw, 3);
    e.pitch = lerp(e.pitch, t.headPitch, 3);
    e.tilt = lerp(e.tilt, t.headTilt, 5);

    // Spine and head: extra rotations multiplied onto the clip's pose. The Head bone's Y is up along the
    // bone; its yaw runs opposite to figure space, so the sign flips here.
    if (b.abdomen) b.abdomen.quaternion.multiply(tmpQ.setFromEuler(new THREE.Euler(e.lean, 0, e.rock)));
    if (b.head) b.head.quaternion.multiply(tmpQ.setFromEuler(new THREE.Euler(e.pitch, -e.yaw, e.tilt)));
    if (!p.standing) for (const [bone, q] of b.legs) bone.quaternion.multiply(q);

    // Arms: aim each bone along the direction the primitive rig would have given it.
    model.updateMatrixWorld(true);
    model.getWorldQuaternion(rootQ);
    const rootInv = tmpQ2.copy(rootQ).invert();
    const aim = (name: string, dir: readonly [number, number, number], k: number): void => {
      const ab = b.arms.get(name);
      if (!ab?.bone.parent) return;
      tmpV.set(dir[0], dir[1], dir[2]).normalize();
      // Desired model-space rotation: the minimal turn from the rest direction, on top of the rest rotation.
      const desired = tmpQ.setFromUnitVectors(ab.restDir, tmpV).multiply(ab.restQ);
      // Parent in model space, then the local rotation that reaches it.
      const parentModel = ab.bone.parent.getWorldQuaternion(tmpQ3).premultiply(rootInv);
      const local = parentModel.invert().multiply(desired);
      ab.cur.slerp(local, Math.min(1, dt * k));
      ab.bone.quaternion.copy(ab.cur);
      ab.bone.updateMatrixWorld(true);
    };
    // The rig's "left" arm (side -1) sits at -x, which on this skeleton is the .R bone, and vice versa.
    const l = armDirections(t.left, -1);
    const r = armDirections(t.right, 1);
    aim("UpperArm.R", l.upper, t.armK);
    aim("LowerArm.R", l.fore, t.armK);
    aim("UpperArm.L", r.upper, t.armK);
    aim("LowerArm.L", r.fore, t.armK);
    // Hand props stay upright in figure space whatever the wrist does.
    for (const [g, wrist] of [[handR.current, b.wristL], [handL.current, b.wristR], [towelRef.current, b.shoulderL]] as const) {
      if (!g || !wrist) continue;
      wrist.getWorldQuaternion(tmpQ).invert().multiply(rootQ);
      g.quaternion.copy(tmpQ);
    }
  });

  const has = (x: Prop): boolean => p.props.includes(x);
  const drink = p.drink ?? null;
  const onClick = p.onClick ?? ((): void => undefined);
  const b = bones.current;

  // Rest-pose hips sit at about 0.95 of the model's height units; seated, the bent legs
  // drop the pelvis so the model is lifted until the head lands at a seated height.
  const y = p.standing ? 0 : 0.76 - 0.95 * scale + 0.2;

  return (
    <group>
      <group position={[0, y, p.standing ? 0 : 0.05]} scale={scale} onClick={onClick}>
        <primitive object={model} />
      </group>
      {/* Attachments ride on bones through portals; the bone frame is Y up along the bone, Z forward. */}
      {b.head &&
        createPortal(
          <group position={[0, 0.1, 0]}>
            {!p.outfit.hasHeadwear && <HatMesh hat={p.hat} color={p.hatColor} />}
            {has("glasses") && (
              <group position={[0, 0.01, 0.1]}>
                {[-1, 1].map((s) => (
                  <mesh key={s} geometry={geo.torus(0.03, 0.003)} position={[s * 0.04, 0, 0]}>
                    <meshStandardMaterial color="#2b2520" roughness={0.4} metalness={0.3} />
                  </mesh>
                ))}
                <mesh geometry={geo.box(0.022, 0.004, 0.004)} position={[0, 0.004, 0]}>
                  <meshStandardMaterial color="#2b2520" roughness={0.4} />
                </mesh>
              </group>
            )}
          </group>,
          b.head,
        )}
      {b.neck &&
        createPortal(
          <group>
            {has("scarf") && (
              <mesh geometry={geo.torus(0.085, 0.032)} position={[0, 0.0, 0.02]} rotation={[Math.PI / 2 + 0.2, 0, 0]} scale={[1.15, 1, 1]}>
                <meshStandardMaterial color="#b8413a" roughness={0.95} />
              </mesh>
            )}
            {has("headphones") && (
              <mesh geometry={geo.torus(0.1, 0.014)} position={[0, -0.02, 0.03]} rotation={[Math.PI / 2 + 0.3, 0, 0]}>
                <meshStandardMaterial color="#222" roughness={0.5} />
              </mesh>
            )}
            {has("pearls") &&
              Array.from({ length: 7 }, (_, i) => {
                const a = Math.PI * (0.2 + (i / 6) * 0.6);
                return (
                  <mesh key={i} geometry={geo.sphere(0.009, 8)} position={[Math.cos(a) * 0.08, -0.06 - Math.sin(a) * 0.03, Math.sin(a) * 0.08 + 0.02]}>
                    <meshStandardMaterial color="#f3ecdd" roughness={0.3} />
                  </mesh>
                );
              })}
          </group>,
          b.neck,
        )}
      {b.shoulderL && p.towel && p.towel !== "none" &&
        createPortal(
          <group ref={towelRef}>
            {/* Figure space: -x is the rig's left, +z forward. The pad sits on top of the shoulder with a flap down each side. */}
            {p.towel === "shoulder" ? (
              <group position={[-0.05, 0.1, -0.01]} rotation={[0, 0, 0.35]}>
                {/* Shoulder bone sits at figure (-0.09, 1.35); the deltoid top is near (-0.15, 1.44). Rolled outward to follow the shoulder slope. */}
                <mesh geometry={geo.box(0.13, 0.012, 0.09)}>
                  <meshStandardMaterial color="#c9c0ad" roughness={1} />
                </mesh>
                <mesh geometry={geo.box(0.13, 0.13, 0.012)} position={[0, -0.065, -0.05]} rotation={[-0.2, 0, 0]}>
                  <meshStandardMaterial color="#c9c0ad" roughness={1} />
                </mesh>
                <mesh geometry={geo.box(0.13, 0.1, 0.012)} position={[0, -0.05, 0.05]} rotation={[0.2, 0, 0]}>
                  <meshStandardMaterial color="#c9c0ad" roughness={1} />
                </mesh>
              </group>
            ) : (
              <mesh geometry={geo.box(0.09, 0.22, 0.015)} position={[-0.14, -0.2, 0.03]} rotation={[0, 0, 0.15]}>
                <meshStandardMaterial color="#c9c0ad" roughness={1} />
              </mesh>
            )}
          </group>,
          b.shoulderL,
        )}
      {b.wristL &&
        createPortal(
          <group position={[0, 0.07, 0]}>
            <group ref={handR}>
              <group position={[0, -0.04, 0]}>{drink !== null && driver.inHand ? <Glass drink={drink} level={driver.level} /> : p.rightHand}</group>
            </group>
          </group>,
          b.wristL,
        )}
      {b.wristR &&
        p.leftHand &&
        createPortal(
          <group position={[0, 0.07, 0]}>
            <group ref={handL}>
              <group position={[0, -0.04, 0]}>{p.leftHand}</group>
            </group>
          </group>,
          b.wristR,
        )}

      {/* The glass on the bar between sips, and the props that live off the body. */}
      {drink !== null && !driver.inHand && !p.standing && (
        <group position={[GLASS_SPOT[0], GLASS_SPOT[1], GLASS_SPOT[2]]}>
          <Glass drink={drink} level={driver.level} />
        </group>
      )}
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
  const r = 0.12;
  if (hat === "flatcap") {
    return (
      <group position={[0, 0.1, 0]}>
        <mesh geometry={geo.hemisphere(r + 0.01)} scale={[1, 0.45, 1.05]}>
          <meshStandardMaterial color={color} roughness={0.95} />
        </mesh>
        <mesh geometry={geo.box(0.17, 0.012, 0.09)} position={[0, 0, r + 0.02]} rotation={[0.15, 0, 0]}>
          <meshStandardMaterial color={color} roughness={0.95} />
        </mesh>
      </group>
    );
  }
  if (hat === "beanie") {
    return (
      <group position={[0, 0.06, 0]}>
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

for (const f of ALL_OUTFIT_FILES) useGLTF.preload(MODELS + f);
