import { memo } from "react";
import { Html } from "@react-three/drei";
import type { ThreeEvent } from "@react-three/fiber";
import type { Drink, PatronState } from "@chaos-pub/shared";
import { seatPosition } from "./layout";
import { Figure, POSES } from "./characters/Figure";
import { Face, type Expression } from "./characters/Face";
import { archetypeFor } from "./characters/archetypes";
import { frame } from "./characters/rig";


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

/**
 * A patron on the shared rig (docs/character-design.md): a fixed look per regular,
 * posture from mood, face from mood and patience. Legs and the lower body sit
 * behind the bar from the camera; the head and shoulders do the acting.
 */
function PatronInner({ patron, onClick }: Props): React.JSX.Element {
  const [x, , z] = seatPosition(patron.seat);
  const facing = Math.atan2(-x, -z); // local +z points at the centre of the horseshoe
  const look = archetypeFor(patron.name, patron.coat, patron.hat);
  const standing = patron.mood === "leaving";
  const pose = standing && patron.owed === 0 ? POSES.wave : POSES[patron.mood];
  const cross = patron.bubble?.red ?? false;
  const expression: Expression = patron.mood === "content" ? "smile" : patron.mood === "impatient" ? (cross ? "open" : "frown") : patron.mood === "leaving" ? "smile" : "neutral";
  const brow = patron.mood === "content" ? 0.25 : patron.mood === "impatient" ? -0.35 : 0;
  const click = (e: ThreeEvent<MouseEvent>): void => {
    e.stopPropagation();
    onClick(patron);
  };
  // The hat is the archetype's for a regular, the server's for an unknown name.
  const headY = frame(look, standing).headY;

  return (
    <group position={[x, 0, z]} rotation={[0, facing, 0]}>
      <Figure
        build={look}
        standing={standing}
        pose={pose}
        coat={look.coat}
        skin={look.skin}
        hat={look.hat}
        hatColor={look.hatColor}
        props={look.props}
        onClick={click}
        phase={patron.seat * 1.7}
      >
        <Face
          skin={look.skin}
          hair={look.hair}
          hairColor={look.hairColor}
          expression={expression}
          brow={brow}
          glasses={look.props.includes("glasses")}
          freckles={look.props.includes("freckles")}
          {...(look.props.includes("rednose") ? { noseColor: "#c46a5a" } : {})}
        />
      </Figure>
      {/* Name tag and speech bubble as DOM overlays anchored above the head. */}
      <Html position={[0, headY + 0.24, 0]} center distanceFactor={6} zIndexRange={[10, 0]} style={{ pointerEvents: "none" }}>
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
