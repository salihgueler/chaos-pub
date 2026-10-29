import { memo } from "react";
import { Html } from "@react-three/drei";
import type { Drink, PatronState } from "@chaos-pub/shared";
import { seatPosition } from "./layout";


/** Four simple glyphs, one per drink (PRD 6.11). Inline SVG so no asset loads. */
export function DrinkGlyph({ drink, size = 18 }: { readonly drink: Drink; readonly size?: number }): React.JSX.Element {
  const common = { width: size, height: size, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 1.8, strokeLinecap: "round" as const, strokeLinejoin: "round" as const, "aria-hidden": true };
  switch (drink) {
    case "beer": // pint
      return (
        <svg {...common}>
          <path d="M7 4h9v16H7z" />
          <path d="M16 8h2a2 2 0 0 1 2 2v4a2 2 0 0 1-2 2h-2" />
          <path d="M7 7h9" />
        </svg>
      );
    case "wine": // glass
      return (
        <svg {...common}>
          <path d="M7 3h10l-1 7a4 4 0 0 1-8 0z" />
          <path d="M12 14v6M8 20h8" />
        </svg>
      );
    case "cola": // bottle
      return (
        <svg {...common}>
          <path d="M10 2h4v4l2 3v11a1 1 0 0 1-1 1H9a1 1 0 0 1-1-1V9l2-3z" />
          <path d="M8 13h8" />
        </svg>
      );
    case "water": // tumbler
      return (
        <svg {...common}>
          <path d="M6 4h12l-1.5 16h-9z" />
          <path d="M7 11h10" />
        </svg>
      );
  }
}

interface Props {
  readonly patron: PatronState;
  readonly onClick: (patron: PatronState) => void;
}

const HAT_HEIGHT = { flatcap: 0.05, beanie: 0.1, none: 0 } as const;

/** Capsule body, sphere head, coat colour and hat; posture is the mood (PRD section 3). */
function PatronInner({ patron, onClick }: Props): React.JSX.Element {
  const [x, , z] = seatPosition(patron.seat);
  const facing = Math.atan2(-x, -z) + Math.PI; // face the centre of the horseshoe
  const leaning = patron.mood === "content";
  const standing = patron.mood === "leaving";
  const bodyY = standing ? 0.85 : 0.76 + 0.55;
  const lean = leaning ? -0.18 : 0;

  return (
    <group position={[x, 0, z]} rotation={[0, facing, 0]}>
      <group rotation={[lean, 0, 0]} position={[0, standing ? 0 : 0, 0]}>
        {/* Body: a capsule 1.1 m tall from the seat. */}
        <mesh position={[0, bodyY, 0]} castShadow onClick={(e) => { e.stopPropagation(); onClick(patron); }}>
          <capsuleGeometry args={[0.2, 0.7, 6, 12]} />
          <meshStandardMaterial color={patron.coat} roughness={0.85} />
        </mesh>
        {/* Head. */}
        <mesh position={[0, bodyY + 0.62, 0]} castShadow onClick={(e) => { e.stopPropagation(); onClick(patron); }}>
          <sphereGeometry args={[0.17, 16, 16]} />
          <meshStandardMaterial color="#d8b595" roughness={0.9} />
        </mesh>
        {patron.hat === "flatcap" && (
          <mesh position={[0, bodyY + 0.75, 0.04]} rotation={[0.15, 0, 0]}>
            <cylinderGeometry args={[0.2, 0.19, HAT_HEIGHT.flatcap, 16]} />
            <meshStandardMaterial color="#3a2f26" roughness={0.9} />
          </mesh>
        )}
        {patron.hat === "beanie" && (
          <mesh position={[0, bodyY + 0.72, 0]}>
            <sphereGeometry args={[0.175, 16, 10, 0, Math.PI * 2, 0, Math.PI / 2]} />
            <meshStandardMaterial color="#6b2a3a" roughness={0.95} />
          </mesh>
        )}
        {/* Crossed arms when impatient: two angled cylinders across the chest. */}
        {patron.mood === "impatient" && (
          <>
            <mesh position={[0, bodyY + 0.1, 0.2]} rotation={[0, 0, 0.9]}>
              <cylinderGeometry args={[0.045, 0.045, 0.4, 8]} />
              <meshStandardMaterial color={patron.coat} roughness={0.85} />
            </mesh>
            <mesh position={[0, bodyY + 0.1, 0.22]} rotation={[0, 0, -0.9]}>
              <cylinderGeometry args={[0.045, 0.045, 0.4, 8]} />
              <meshStandardMaterial color={patron.coat} roughness={0.85} />
            </mesh>
          </>
        )}
      </group>
      {/* Name tag and speech bubble as DOM overlays anchored above the head. */}
      <Html position={[0, bodyY + 1.05, 0]} center distanceFactor={6} zIndexRange={[10, 0]} style={{ pointerEvents: "none" }}>
        <div className="tag">
          <div className="tag__name">{patron.name}</div>
          {patron.bubble && (
            <div className={`bubble ${patron.bubble.red ? "bubble--red" : ""}`}>
              <DrinkGlyph drink={patron.bubble.drink} />
              <span className="bubble__no">#{patron.bubble.orderNo}</span>
            </div>
          )}
          {patron.wantsToPay && (
            <div className="bubble bubble--bill" title="wants to pay">
              <span className="bubble__bill">£{patron.owed.toFixed(2)}</span>
            </div>
          )}
        </div>
      </Html>
    </group>
  );
}


export const Patron = memo(
  PatronInner,
  (a, b) =>
    a.onClick === b.onClick &&
    a.patron.id === b.patron.id &&
    a.patron.mood === b.patron.mood &&
    a.patron.wantsToPay === b.patron.wantsToPay &&
    a.patron.owed === b.patron.owed &&
    a.patron.bubble?.drink === b.patron.bubble?.drink &&
    a.patron.bubble?.orderNo === b.patron.bubble?.orderNo &&
    a.patron.bubble?.red === b.patron.bubble?.red,
);
