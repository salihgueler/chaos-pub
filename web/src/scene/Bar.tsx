import { useMemo } from "react";
import * as THREE from "three";
import { PALETTE, ROOM } from "./theme";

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

  const body = useMemo(() => {
    // Shape +y maps to world -z under rotateX(+PI/2); the extrude (+z) then points to -y,
    // so translate up by the height to stand the body on the floor.
    const geo = new THREE.ExtrudeGeometry(horseshoe(outer, inner, ret), { depth: ROOM.barHeight, bevelEnabled: false, curveSegments: 48 });
    geo.rotateX(Math.PI / 2);
    geo.translate(0, ROOM.barHeight, 0);
    return geo;
  }, [outer, inner, ret]);

  const top = useMemo(() => {
    const geo = new THREE.ExtrudeGeometry(horseshoe(outer + 0.06, inner - 0.06, ret), { depth: 0.06, bevelEnabled: false, curveSegments: 48 });
    geo.rotateX(Math.PI / 2);
    geo.translate(0, 0.06, 0);
    return geo;
  }, [outer, inner, ret]);

  const rail = useMemo(() => new THREE.TubeGeometry(railPath(outer + 0.05, ret), 160, 0.025, 10, false), [outer, ret]);

  return (
    <group>
      <mesh geometry={body} position={[0, 0.002, 0]} castShadow receiveShadow>
        <meshStandardMaterial color={PALETTE.mahogany} roughness={0.6} metalness={0.05} />
      </mesh>
      <mesh geometry={top} position={[0, ROOM.barHeight, 0]} receiveShadow>
        <meshStandardMaterial color={PALETTE.barTop} roughness={0.35} metalness={0.1} />
      </mesh>
      <mesh geometry={rail} position={[0, ROOM.barHeight - 0.12, 0]}>
        <meshStandardMaterial color={PALETTE.brass} roughness={0.25} metalness={0.9} />
      </mesh>
      {/* Taps on the far arc's bar top, in front of the bartender; three brass fonts with black handles. */}
      {[-0.5, 0, 0.5].map((x) => (
        <group key={x} position={[x, ROOM.barHeight + 0.06, -(ROOM.barRadius - 0.12)]}>
          <mesh position={[0, 0.18, 0]}>
            <cylinderGeometry args={[0.03, 0.035, 0.36, 12]} />
            <meshStandardMaterial color={PALETTE.brass} roughness={0.3} metalness={0.9} />
          </mesh>
          <mesh position={[0, 0.4, 0.04]} rotation={[0.5, 0, 0]}>
            <cylinderGeometry args={[0.018, 0.018, 0.18, 8]} />
            <meshStandardMaterial color="#111" roughness={0.5} />
          </mesh>
        </group>
      ))}
    </group>
  );
}
