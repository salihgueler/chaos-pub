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
  const snapshot = usePub((s) => s.snapshot);
  const happy = snapshot?.happyHour.active ?? false;
  const drunk = (snapshot?.bartender.bac ?? 0) >= 90;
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
          {/* KNOWN GAP (milestone 5): this Html never mounts in the DOM while the notice next to it does; same props, same code path, no console error. Prices show on the notice during happy hour and in the Water tooltip meanwhile. */}
          <div className="chalk__title">{chalk("ALES...", drunk)}</div>
          <pre className="chalk__list">{(["beer", "wine", "cola", "water"] as const).map((d) => `${chalk(NAMES[d], drunk).padEnd(10)} ${price(d)}`).join("\n")}</pre>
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
