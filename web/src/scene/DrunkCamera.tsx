import { useRef } from "react";
import { useFrame } from "@react-three/fiber";
import { ROOM } from "./theme";
import { usePub } from "../store";

const MAX_TILT = (4 * Math.PI) / 180; // PRD: up to 4 degrees at BAC 100

/**
 * Keeps the fixed camera looking at the bar and adds the drunk tilt: a slow roll
 * that grows with BAC. Water un-tilts it (the BAC drop does that on its own).
 * Reduced motion disables the tilt entirely (PRD section 7).
 */
export function DrunkCamera(): null {
  const reducedMotion = usePub((s) => s.reducedMotion);
  const bac = usePub((s) => s.snapshot?.bartender.bac ?? 0);
  const roll = useRef(0);

  useFrame(({ camera, clock }, dt) => {
    const targetAmount = reducedMotion ? 0 : (bac / 100) * MAX_TILT;
    roll.current += (targetAmount - roll.current) * Math.min(1, dt * 1.5);
    camera.position.set(...ROOM.camera.position);
    camera.lookAt(...ROOM.camera.lookAt);
    camera.rotateZ(Math.sin(clock.elapsedTime * 0.7) * roll.current);
  });
  return null;
}
