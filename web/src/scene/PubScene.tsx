import { Canvas } from "@react-three/fiber";
import { Room } from "./Room";
import { Bar } from "./Bar";
import { Pendant } from "./Pendant";
import { Stools } from "./Stools";
import { ROOM } from "./theme";

const DEBUG_TOPDOWN = new URLSearchParams(window.location.search).has("topdown");

/**
 * Fixed camera (D8, D23): behind and above the bartender's shoulder inside the
 * horseshoe, looking out over the bar at the stools. No orbit, no zoom.
 */
export function PubScene(): React.JSX.Element {
  return (
    <Canvas
      shadows
      dpr={[1, 2]}
      camera={DEBUG_TOPDOWN ? { position: [0, 3.3, 0.01], fov: 100, near: 0.1, far: 40 } : { position: [...ROOM.camera.position], fov: ROOM.camera.fov, near: 0.1, far: 40 }}
      onCreated={({ camera }) => (DEBUG_TOPDOWN ? camera.lookAt(0, 0, 0) : camera.lookAt(...ROOM.camera.lookAt))}
      style={{ position: "absolute", inset: 0, background: "#120c08" }}
    >
      {/* Dim cool fill from the ceiling; the pendant is the warm key light. */}
      <hemisphereLight args={["#6d8a8f", "#1a110c", 0.55]} />
      {/* Soft warm fill from the two small right-wall lamps the PRD describes; geometry comes in milestone 4. */}
      <pointLight position={[2.9, 2.2, -1.5]} color="#f0a070" intensity={6} distance={8} decay={2} />
      <pointLight position={[2.9, 2.2, 0.8]} color="#f0a070" intensity={4} distance={8} decay={2} />
      <Room />
      <Bar />
      <Stools />
      <Pendant />
    </Canvas>
  );
}
