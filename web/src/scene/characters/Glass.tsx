import { memo } from "react";
import type { Drink } from "@chaos-pub/shared";
import { geo } from "./rig";

const LIQUID: Readonly<Record<Drink, string>> = { beer: "#d9a23a", wine: "#7a1f2e", cola: "#3a2418", water: "#bcd8e6" };

interface Props {
  readonly drink: Drink;
  /** 0 empty to 1 full. */
  readonly level: number;
}

/**
 * Character design 6.2: pint, wine glass, cola bottle, tumbler. Local origin is the
 * base of the glass; it stands on +y. Glass is physical with transmission so the
 * pendants show through; the liquid is a plain cylinder scaled to the level.
 */
function GlassInner({ drink, level }: Props): React.JSX.Element {
  const glassMat = <meshPhysicalMaterial color="#e8f0f0" roughness={0.05} transmission={0.6} thickness={0.03} transparent opacity={0.6} />;
  const lv = Math.max(0, Math.min(1, level));
  switch (drink) {
    case "beer": {
      const h = 0.15;
      return (
        <group>
          <mesh geometry={geo.cylinder(0.04, 0.034, h, 14)} position={[0, h / 2, 0]}>{glassMat}</mesh>
          {lv > 0.02 && (
            <mesh geometry={geo.cylinder(0.036, 0.031, 1, 14)} position={[0, (h * 0.9 * lv) / 2 + 0.005, 0]} scale={[1, h * 0.9 * lv, 1]}>
              <meshStandardMaterial color={LIQUID.beer} roughness={0.3} transparent opacity={0.92} />
            </mesh>
          )}
          {lv > 0.3 && (
            <mesh geometry={geo.cylinder(0.037, 0.036, 0.012, 14)} position={[0, h * 0.9 * lv + 0.011, 0]}>
              <meshStandardMaterial color="#f6efdc" roughness={0.9} />
            </mesh>
          )}
        </group>
      );
    }
    case "wine":
      return (
        <group>
          <mesh geometry={geo.cylinder(0.03, 0.03, 0.006, 14)} position={[0, 0.003, 0]}>{glassMat}</mesh>
          <mesh geometry={geo.cylinder(0.005, 0.005, 0.07, 8)} position={[0, 0.04, 0]}>{glassMat}</mesh>
          <mesh geometry={geo.sphere(0.045, 14)} position={[0, 0.115, 0]} scale={[1, 1.15, 1]}>{glassMat}</mesh>
          {lv > 0.02 && (
            <mesh geometry={geo.sphere(0.041, 14)} position={[0, 0.1, 0]} scale={[1, 0.45 + 0.6 * lv, 1]}>
              <meshStandardMaterial color={LIQUID.wine} roughness={0.25} transparent opacity={0.95} />
            </mesh>
          )}
        </group>
      );
    case "cola":
      return (
        <group>
          <mesh geometry={geo.cylinder(0.03, 0.03, 0.14, 14)} position={[0, 0.07, 0]}>
            <meshPhysicalMaterial color="#3a2418" roughness={0.15} transmission={0.2} thickness={0.1} />
          </mesh>
          <mesh geometry={geo.cylinder(0.012, 0.03, 0.05, 12)} position={[0, 0.165, 0]}>
            <meshPhysicalMaterial color="#3a2418" roughness={0.15} transmission={0.2} thickness={0.1} />
          </mesh>
          <mesh geometry={geo.cylinder(0.013, 0.013, 0.012, 10)} position={[0, 0.196, 0]}>
            <meshStandardMaterial color="#b8413a" roughness={0.6} />
          </mesh>
          <mesh geometry={geo.cylinder(0.0305, 0.0305, 0.05, 14)} position={[0, 0.075, 0]}>
            <meshStandardMaterial color="#b8413a" roughness={0.8} />
          </mesh>
        </group>
      );
    case "water": {
      const h = 0.1;
      return (
        <group>
          <mesh geometry={geo.cylinder(0.035, 0.03, h, 14)} position={[0, h / 2, 0]}>{glassMat}</mesh>
          {lv > 0.02 && (
            <mesh geometry={geo.cylinder(0.031, 0.028, 1, 14)} position={[0, (h * 0.85 * lv) / 2 + 0.004, 0]} scale={[1, h * 0.85 * lv, 1]}>
              <meshStandardMaterial color={LIQUID.water} roughness={0.1} transparent opacity={0.55} />
            </mesh>
          )}
        </group>
      );
    }
  }
}

export const Glass = memo(GlassInner);
