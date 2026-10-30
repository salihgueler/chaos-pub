import { useMemo } from "react";
import * as THREE from "three";
import { PALETTE, ROOM } from "./theme";
import { seatPosition } from "./layout";
import { usePubTextures } from "./textures";

/**
 * The horseshoe bar: a half-ring (far side, where the stools are) plus two straight
 * returns toward the camera. One extruded shape so the brass rail and the mahogany
 * front share an outline.
 *
 * Shapes are drawn in the x/y plane and extruded along +z. rotateX(+PI/2) maps shape
 * -y to world -z and the extrude to world -y, so the arc is drawn on negative shape y
 * (it lands away from the camera, verified top-down) and the geometry is translated up by its height.
 */
function horseshoe(outer: number, inner: number, returnLength: number): THREE.Shape {
  // One outline: outer edge away and around, across the open end, inner edge back.
  // Drawing it as one path (not outer + hole) leaves the open end genuinely open.
  const s = new THREE.Shape();
  s.moveTo(outer, returnLength);
  s.lineTo(outer, 0);
  s.absarc(0, 0, outer, 0, -Math.PI, true); // right (0) under the bottom (-y) to left (-PI)
  s.lineTo(-outer, returnLength);
  s.lineTo(-inner, returnLength); // across the end of the left return
  s.lineTo(-inner, 0);
  s.absarc(0, 0, inner, -Math.PI, 0, false); // back along the inner edge
  s.lineTo(inner, returnLength);
  s.closePath(); // across the end of the right return
  return s;
}

function railPath(radius: number, returnLength: number): THREE.CurvePath<THREE.Vector3> {
  const path = new THREE.CurvePath<THREE.Vector3>();
  path.add(new THREE.LineCurve3(new THREE.Vector3(radius, 0, returnLength), new THREE.Vector3(radius, 0, 0)));
  const arcPoints: THREE.Vector3[] = [];
  for (let i = 0; i <= 48; i++) {
    const a = (i / 48) * Math.PI; // 0 (right) to PI (left), through -z
    arcPoints.push(new THREE.Vector3(Math.cos(a) * radius, 0, -Math.sin(a) * radius));
  }
  path.add(new THREE.CatmullRomCurve3(arcPoints, false, "catmullrom", 0));
  path.add(new THREE.LineCurve3(new THREE.Vector3(-radius, 0, 0), new THREE.Vector3(-radius, 0, returnLength)));
  return path;
}

export function Bar(): React.JSX.Element {
  const outer = ROOM.barRadius + ROOM.barWidth / 2;
  const inner = ROOM.barRadius - ROOM.barWidth / 2;
  const ret = ROOM.returnLength;
  const tex = usePubTextures();

  const body = useMemo(() => {
    // Shape +y maps to world -z under rotateX(+PI/2); the extrude (+z) then points to -y,
    // so translate up by the height to stand the body on the floor.
    const geo = new THREE.ExtrudeGeometry(horseshoe(outer, inner, ret), { depth: ROOM.barHeight, bevelEnabled: false, curveSegments: 64 });
    geo.rotateX(Math.PI / 2);
    geo.translate(0, ROOM.barHeight, 0);
    return geo;
  }, [outer, inner, ret]);

  const top = useMemo(() => {
    const geo = new THREE.ExtrudeGeometry(horseshoe(outer + 0.07, inner - 0.07, ret), {
      depth: 0.05,
      bevelEnabled: true,
      bevelThickness: 0.015,
      bevelSize: 0.015,
      bevelSegments: 2,
      curveSegments: 64,
    });
    geo.rotateX(Math.PI / 2);
    geo.translate(0, 0.065, 0);
    return geo;
  }, [outer, inner, ret]);

  const rail = useMemo(() => new THREE.TubeGeometry(railPath(outer + 0.06, ret), 160, 0.022, 10, false), [outer, ret]);
  const footRail = useMemo(() => new THREE.TubeGeometry(railPath(outer + 0.22, ret), 160, 0.018, 10, false), [outer, ret]);

  return (
    <group>
      <mesh geometry={body} position={[0, 0.002, 0]} castShadow receiveShadow>
        <meshStandardMaterial map={tex.barFront} color="#cdb79c" roughness={0.6} metalness={0.02} />
      </mesh>
      <mesh geometry={top} position={[0, ROOM.barHeight, 0]} receiveShadow>
        <meshStandardMaterial map={tex.barTop} color="#d8c0a0" roughness={0.28} metalness={0.08} />
      </mesh>
      {/* Brass arm rail along the outer edge and a foot rail near the floor. */}
      <mesh geometry={rail} position={[0, ROOM.barHeight - 0.14, 0]}>
        <meshStandardMaterial color={PALETTE.brass} roughness={0.25} metalness={0.9} />
      </mesh>
      <mesh geometry={footRail} position={[0, 0.2, 0]}>
        <meshStandardMaterial color={PALETTE.brass} roughness={0.3} metalness={0.9} />
      </mesh>
      {/* Beer mats in front of each stool. */}
      {Array.from({ length: ROOM.stoolCount }, (_, i) => {
        const [sx, , sz] = seatPosition(i);
        const len = Math.hypot(sx, sz);
        const r = ROOM.barRadius + 0.12;
        return (
          <mesh key={i} position={[(sx / len) * r, ROOM.barHeight + 0.072, (sz / len) * r]} rotation={[-Math.PI / 2, 0, Math.atan2(sx, sz) + i * 0.3]}>
            <circleGeometry args={[0.055, 24]} />
            <meshStandardMaterial color={i % 2 ? "#c9b18a" : "#8a3b2a"} roughness={0.95} />
          </mesh>
        );
      })}
      {/* Three tap fonts on the far arc in front of the bartender: brass column, chrome spout, black handle. */}
      {[-0.42, 0, 0.42].map((x) => (
        <group key={x} position={[x, ROOM.barHeight + 0.07, -(ROOM.barRadius - 0.16)]}>
          <mesh position={[0, 0.015, 0]}>
            <cylinderGeometry args={[0.055, 0.065, 0.03, 16]} />
            <meshStandardMaterial color={PALETTE.brass} roughness={0.3} metalness={0.9} />
          </mesh>
          <mesh position={[0, 0.17, 0]}>
            <cylinderGeometry args={[0.022, 0.028, 0.3, 12]} />
            <meshStandardMaterial color={PALETTE.brass} roughness={0.25} metalness={0.9} />
          </mesh>
          <mesh position={[0, 0.3, 0.05]} rotation={[Math.PI / 2, 0, 0]}>
            <cylinderGeometry args={[0.012, 0.012, 0.1, 8]} />
            <meshStandardMaterial color="#cfd4d6" roughness={0.2} metalness={0.95} />
          </mesh>
          <mesh position={[0, 0.42, 0.01]} rotation={[0.35, 0, 0]}>
            <capsuleGeometry args={[0.02, 0.14, 4, 8]} />
            <meshStandardMaterial color="#141414" roughness={0.4} />
          </mesh>
          <mesh position={[0, 0.5, 0.045]} rotation={[0.35, 0, 0]}>
            <boxGeometry args={[0.05, 0.07, 0.01]} />
            <meshStandardMaterial color={["#b8413a", "#1f6a3a", "#c89b3c"][Math.round(x / 0.42) + 1] ?? "#999"} roughness={0.6} />
          </mesh>
        </group>
      ))}
    </group>
  );
}
