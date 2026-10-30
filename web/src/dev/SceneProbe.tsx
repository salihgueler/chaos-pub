import { useEffect } from "react";
import { useThree } from "@react-three/fiber";
import type { Scene } from "three";

declare global {
  interface Window {
    __pubScene?: Scene;
  }
}

/** Dev aid (`?probe`): exposes the three.js scene on `window.__pubScene` so a headless browser can inspect it. */
export function SceneProbe(): null {
  const scene = useThree((s) => s.scene);
  useEffect(() => {
    window.__pubScene = scene;
    return () => {
      delete window.__pubScene;
    };
  }, [scene]);
  return null;
}
