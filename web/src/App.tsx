import { useEffect } from "react";
import { PubScene } from "./scene/PubScene";
import { Hud } from "./hud/Hud";
import { useBackOffice } from "./backOffice";
import { usePub } from "./store";

export function App(): React.JSX.Element {
  const send = useBackOffice();

  // Keyboard shortcuts (PRD 6.4, D15).
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.target instanceof HTMLElement && ["INPUT", "TEXTAREA"].includes(e.target.tagName)) return;
      const snap = usePub.getState().snapshot;
      switch (e.key) {
        case "ArrowLeft":
        case "a":
        case "A":
          e.preventDefault();
          send({ type: "move", dir: -1 });
          return;
        case "ArrowRight":
        case "d":
        case "D":
          e.preventDefault();
          send({ type: "move", dir: 1 });
          return;
        case " ":
          e.preventDefault();
          send({ type: "pickUp" });
          return;
        case "Enter":
          if (snap) send({ type: "act" });
          return;
        case "w":
        case "W":
          send({ type: "drinkWater" });
          return;
        case "h":
        case "H":
          send({ type: "happyHour" });
          return;
        case "m":
        case "M":
          usePub.getState().toggleMute();
          return;
        case "1":
          if (snap?.offer) send({ type: "answerOffer", drink: "beer" });
          return;
        case "2":
          if (snap?.offer) send({ type: "answerOffer", drink: "wine" });
          return;
        case "3":
          if (snap?.offer) send({ type: "answerOffer", drink: "cola" });
          return;
        case "4":
          if (snap?.offer) send({ type: "answerOffer", drink: "water" });
          return;
        case "e":
        case "E":
          send({ type: "echo", payload: { key: "E", at: Date.now() } });
          return;
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [send]);

  return (
    <>
      <PubScene send={send} />
      <Hud send={send} />
    </>
  );
}
