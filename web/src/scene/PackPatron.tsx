import { useEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import { useGLTF, Html } from "@react-three/drei";
import * as THREE from "three";
import { SkeletonUtils } from "three/examples/jsm/Addons.js";
import type { PatronState } from "@chaos-pub/shared";
import { seatPosition } from "./layout";
import { archetypeFor } from "./characters/archetypes";

const MODEL = "/models/quaternius/Casual_Hoodie.gltf";
/** Model is 1.87 units tall in rest pose; a seated regular at 1.70 m. */
const SCALE = 1.7 / 1.87;

/** Extra rotation applied to a bone on top of the clip, in its local frame (degrees). */
type Tweak = readonly [string, number, number, number];
/** Seated pose: thighs forward, shins down, arms down onto the bar, a slight forward lean. */
const SEATED: readonly Tweak[] = [
  ["UpperLeg.L", -85, 0, 0],
  ["UpperLeg.R", -85, 0, 0],
  ["LowerLeg.L", 80, 0, 0],
  ["LowerLeg.R", 80, 0, 0],
  ["Abdomen", 8, 0, 0],
  ["UpperArm.L", 25, 0, 20],
  ["UpperArm.R", 25, 0, -20],
  ["LowerArm.L", -55, 0, 0],
  ["LowerArm.R", -55, 0, 0],
];

interface Props {
  readonly patron: PatronState;
}

/**
 * Prototype for the asset-pack direction (docs/character-design.md, follow-up):
 * a Quaternius "Ultimate Modular Men" character (CC0) on a stool. The pack has
 * no seated or drinking clip, so Idle_Neutral runs for breathing and weight shift
 * and the legs, spine and arms are posed on top of it every frame.
 */
export function PackPatron({ patron }: Props): React.JSX.Element {
  const { scene, animations } = useGLTF(MODEL);
  const look = archetypeFor(patron.name, patron.coat, patron.hat);
  const [x, , z] = seatPosition(patron.seat);
  const facing = Math.atan2(-x, -z);

  // Each instance gets its own skeleton and materials; tint by material name.
  const model = useMemo(() => {
    const m = SkeletonUtils.clone(scene);
    m.traverse((o) => {
      if (o instanceof THREE.Mesh || o instanceof THREE.SkinnedMesh) {
        o.castShadow = true;
        const mats = Array.isArray(o.material) ? o.material : [o.material];
        o.material = mats.map((mat) => {
          const c = (mat as THREE.MeshStandardMaterial).clone();
          if (c.name === "Purple") c.color.set(look.coat);
          if (c.name === "Hair" || c.name === "Eyebrows") c.color.set(look.hairColor);
          if (c.name === "Skin") c.color.set(look.skin);
          c.roughness = 0.85;
          return c;
        });
        if (o.material.length === 1) o.material = o.material[0] as THREE.Material;
      }
    });
    return m;
  }, [scene, look.coat, look.hairColor, look.skin]);

  const mixer = useMemo(() => new THREE.AnimationMixer(model), [model]);
  const bones = useRef<Map<string, { bone: THREE.Bone; q: THREE.Quaternion }>>(new Map());

  useEffect(() => {
    const clip = THREE.AnimationClip.findByName(animations, "Idle_Neutral") ?? animations[0];
    if (clip) mixer.clipAction(clip).play();
    const map = new Map<string, { bone: THREE.Bone; q: THREE.Quaternion }>();
    for (const [name, rx, ry, rz] of SEATED) {
      const bone = model.getObjectByName(name);
      if (bone instanceof THREE.Bone) {
        map.set(name, { bone, q: new THREE.Quaternion().setFromEuler(new THREE.Euler(THREE.MathUtils.degToRad(rx), THREE.MathUtils.degToRad(ry), THREE.MathUtils.degToRad(rz))) });
      }
    }
    bones.current = map;
    return () => {
      mixer.stopAllAction();
    };
  }, [animations, mixer, model]);

  useFrame((_, dt) => {
    mixer.update(dt);
    // Pose on top of the clip: the clip wrote the bone quaternion this frame, so multiply the tweak in.
    for (const { bone, q } of bones.current.values()) bone.quaternion.multiply(q);
  });

  const headY = 1.62;
  return (
    <group position={[x, 0, z]} rotation={[0, facing, 0]}>
      {/* Seated: the bent legs drop the pelvis, so the model is lifted until the head top sits at about 1.65 m like the rig patrons. */}
      <primitive object={model} position={[0, 0.76 - 0.95 * SCALE + 0.2, 0.05]} scale={SCALE} />
      <Html position={[0, headY + 0.24, 0]} center distanceFactor={6} zIndexRange={[10, 0]} style={{ pointerEvents: "none" }}>
        <div className="tag">
          <div className="tag__name">{patron.name}</div>
        </div>
      </Html>
    </group>
  );
}

useGLTF.preload(MODEL);
