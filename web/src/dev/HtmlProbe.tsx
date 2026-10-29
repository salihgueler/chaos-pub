import { Canvas } from "@react-three/fiber";
import { Html } from "@react-three/drei";

/** Isolation probe for the chalkboard gap: two transform Html elements, no store. Open /?probe=html */
export function HtmlProbe(): React.JSX.Element {
  return (
    <Canvas camera={{ position: [0.3, 2.3, 2.4], fov: 56 }} onCreated={({ camera }) => camera.lookAt(0, 1, -2.3)}>
      <ambientLight intensity={1} />
      {/* Sacrificial first Html: with drei 10.7.9 + React 19.3 the first Html in a Canvas never commits. */}
      <Html><span data-probe="sacrificial" /></Html>
      {[-0.4, -2.05, -1.6, 2.05, -2.4].map((x) => (
        <group key={x} position={[x, 2.1, -3.46]}>
          <Html transform distanceFactor={1.9}>
            <div data-probe={`x${x}`}>x={x}</div>
          </Html>
        </group>
      ))}
      <group position={[0, 2.62, -3.46]}>
        <Html transform distanceFactor={2.4} zIndexRange={[4, 0]}>
          <div className="chalk chalk--notice" data-probe="notice">CHAOS PUB</div>
        </Html>
      </group>
      <group position={[1.5, 1.5, -3.46]}>
        <Html transform distanceFactor={2.4}>
          <div data-probe="plain">plain, no zIndexRange</div>
        </Html>
      </group>
    </Canvas>
  );
}
