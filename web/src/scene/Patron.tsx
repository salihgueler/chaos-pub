import { memo, useMemo, Suspense } from "react";
import { Html } from "@react-three/drei";
import type { ThreeEvent } from "@react-three/fiber";
import type { Drink, PatronReaction, PatronState } from "@chaos-pub/shared";
import { Glass } from "./characters/Glass";
import { seatPosition, servePosition } from "./layout";
import { ROOM } from "./theme";
import { usePub } from "../store";
import { PackFigure } from "./characters/PackFigure";
import { POSES } from "./characters/rig";
import type { Gaze } from "./characters/poseDriver";
import { archetypeFor } from "./characters/archetypes";
import { outfitFor } from "./characters/outfits";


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
  /** Closing time: the card covers the view, so the DOM tags come down. */
  readonly quiet?: boolean;
  /** The bartender stands at this stool (D38): the tag gets a brass edge so you know who Space and Enter act on. */
  readonly front?: boolean;
}

/**
 * A patron from the Quaternius packs (docs/character-design.md, pack section): a
 * fixed outfit and tints per regular, posture from mood, reactions and gaze from
 * the server. Faces are the pack's own, so mood shows in the body, not the brows.
 */
function PatronInner({ patron, onClick, quiet = false, front = false }: Props): React.JSX.Element {
  const [x, , z] = seatPosition(patron.seat);
  const facing = Math.atan2(-x, -z); // local +z points at the centre of the horseshoe
  const look = archetypeFor(patron.name, patron.coat, patron.hat);
  const outfit = useMemo(() => outfitFor(patron.name, look), [patron.name, look]);
  const standing = patron.mood === "leaving";
  const pose = standing && patron.owed === 0 ? POSES.wave : POSES[patron.mood];
  const rx = patron.lastEvent;
  const reacting = (kind: PatronReaction, upto: number): boolean => rx !== null && rx.kind === kind && rx.age < upto;
  const click = (e: ThreeEvent<MouseEvent>): void => {
    e.stopPropagation();
    onClick(patron);
  };
  // Seated head height for a 1.84 m model scaled to the archetype, used for the tag and the gaze pitch.
  const headY = standing ? look.height - 0.1 : 1.52 + (look.height - 1.7) * 0.5;
  const reducedMotion = usePub((s) => s.reducedMotion);

  // Gaze (character design 6.4): the server says what to look at, the client works out the angle.
  // Select a primitive: returning servePosition()'s fresh array from the selector made
  // zustand see a new value every render and React loop until it gave up.
  const stand = usePub((s) => s.snapshot?.bartender.stand ?? 2);
  const bartenderAt = servePosition(stand);
  const toLocal = (wx: number, wy: number, wz: number): Gaze => {
    const dx = wx - x;
    const dz = wz - z;
    const lx = dx * Math.cos(facing) - dz * Math.sin(facing);
    const lz = dx * Math.sin(facing) + dz * Math.cos(facing);
    const dist = Math.hypot(lx, lz);
    return { yaw: Math.atan2(lx, lz), pitch: Math.atan2(headY - wy, dist) };
  };
  const gaze: Gaze =
    patron.look === "bartender" ? toLocal(bartenderAt[0], 1.45, bartenderAt[2])
    : patron.look === "ticket" ? toLocal(bartenderAt[0], ROOM.barHeight + 0.22, bartenderAt[2]) // the ticket rides in the bartender's hand
    : patron.look === "glass" ? { yaw: 0.25, pitch: 0.4 }
    : "wander";

  return (
    <group position={[x, 0, z]} rotation={[0, facing, 0]}>
      {/* Own boundary: a model still loading must not suspend the parent, which would hide the
          whole scene and tear down every drei <Html> root (React then throws on the stale unmount). */}
      <Suspense fallback={null}>
        <PackFigure
          outfit={outfit}
          height={look.height}
          standing={standing}
          pose={pose}
          hat={look.hat}
          hatColor={look.hatColor}
          props={look.props}
          onClick={click}
          phase={patron.seat * 1.7}
          gaze={gaze}
          drink={patron.holding}
          drinkKey={patron.servedAt}
          reaction={rx}
          still={reducedMotion}
          rightHand={
            reacting("wrongDrink", 1.6) && patron.bubble ? (
              <Glass drink={patron.bubble.drink === "wine" ? "beer" : "wine"} level={1} />
            ) : undefined
          }
        />
      </Suspense>
      {/* Name tag and speech bubble as DOM overlays anchored above the head. */}
      {!quiet && (
      <Html position={[0, headY + 0.5, 0]} center distanceFactor={6} zIndexRange={[10, 0]} style={{ pointerEvents: "none" }}>
        <div className={front ? "tag tag--front" : "tag"}>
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
      )}
    </group>
  );
}


export const Patron = memo(
  PatronInner,
  (a, b) =>
    a.onClick === b.onClick &&
    a.quiet === b.quiet &&
    a.front === b.front &&
    a.patron.id === b.patron.id &&
    a.patron.mood === b.patron.mood &&
    a.patron.wantsToPay === b.patron.wantsToPay &&
    a.patron.owed === b.patron.owed &&
    a.patron.bubble?.drink === b.patron.bubble?.drink &&
    a.patron.bubble?.orderNo === b.patron.bubble?.orderNo &&
    a.patron.bubble?.red === b.patron.bubble?.red &&
    a.patron.look === b.patron.look &&
    a.patron.holding === b.patron.holding &&
    a.patron.servedAt === b.patron.servedAt &&
    a.patron.lastEvent?.kind === b.patron.lastEvent?.kind &&
    // Age moves every snapshot; re-render only when a beat boundary is crossed (0.45, 0.9, 1.2, 1.6 s).
    bucket(a.patron.lastEvent?.age) === bucket(b.patron.lastEvent?.age),
);

function bucket(age: number | undefined): number {
  if (age === undefined) return -1;
  return age < 0.45 ? 0 : age < 0.9 ? 1 : age < 1.2 ? 2 : age < 1.6 ? 3 : 4;
}
