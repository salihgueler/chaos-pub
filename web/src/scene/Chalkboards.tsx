import { Html } from "@react-three/drei";
import { PRICES, type Drink } from "@chaos-pub/shared";
import { ROOM } from "./theme";
import { usePub } from "../store";

const NAMES: Readonly<Record<Drink, string>> = { beer: "Ale", wine: "Red wine", cola: "Cola", water: "Water" };

/** Chalkboard text, misspelled on purpose above BAC 90 (fun beat 4). */
function chalk(text: string, drunk: boolean): string {
  if (!drunk) return text;
  return text.replace("Ale", "Ael").replace("Red wine", "Red wnie").replace("Cola", "Colla").replace("Water", "Wtaer").replace("CHAOS PUB", "CHOAS PUB");
}

/**
 * The two chalkboards from the photo (PRD section 3): the menu on the left wall with
 * live prices (halved during happy hour), the notice on the back wall above the mirror.
 * DOM text over the boards' geometry, so it stays crisp and readable.
 */
export function Chalkboards(): React.JSX.Element {
  // Select only what the boards show. Subscribing to the whole snapshot re-rendered this
  // component (and drei's per-Html React roots) at 10 Hz, and the menu's root never
  // reached its first commit; that was the milestone 4 "never mounts" gap.
  const happy = usePub((s) => s.snapshot?.happyHour.active ?? false);
  const drunk = usePub((s) => (s.snapshot?.bartender.bac ?? 0) >= 90);
  const halfW = ROOM.width / 2;
  const halfD = ROOM.depth / 2;
  const price = (d: Drink): string => {
    const base = PRICES[d];
    const p = happy && (d === "beer" || d === "wine") ? base / 2 : base;
    return p === 0 ? "free" : `£${p.toFixed(2)}`;
  };

  return (
    <group>
      {/* Menu: back wall, left of the mirror, where the bartender-side camera can read it. */}
      <group position={[-2.05, 2.1, -halfD + 0.14]}>
      <Html transform distanceFactor={1.9} zIndexRange={[4, 0]} style={{ pointerEvents: "none" }}>
        <div className={`chalk chalk--menu ${happy ? "chalk--happy" : ""}`}>
          <div className="chalk__title">{chalk("ALES...", drunk)}</div>
          {(["beer", "wine", "cola", "water"] as const).map((d) => (
            <div key={d} className="chalk__row">
              <span>{chalk(NAMES[d], drunk)}</span>
              <span className={happy && (d === "beer" || d === "wine") ? "chalk__price chalk__price--cut" : "chalk__price"}>{price(d)}</span>
            </div>
          ))}
        </div>
      </Html>
      </group>
      {/* Notice, back wall above the mirror. */}
      <group position={[0, 2.62, -halfD + 0.14]}>
      <Html transform distanceFactor={2.4} zIndexRange={[4, 0]} style={{ pointerEvents: "none" }}>
        <div className={`chalk chalk--notice ${happy ? "chalk--happy" : ""}`}>
          {happy ? "HAPPY HOUR  ·  half price ales & wine" : chalk("CHAOS PUB  ·  FIFO ALE  ·  TAB HOUSE", drunk)}
        </div>
      </Html>
      </group>
    </group>
  );
}
