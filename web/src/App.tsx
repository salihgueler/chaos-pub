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
        case " ":
          e.preventDefault();
          send({ type: "takeOrder" });
          return;
        case "Enter":
          if (snap?.ticket) send({ type: "serve", patronId: snap.ticket.patronId });
          return;
        case "w":
        case "W":
          send({ type: "drinkWater" });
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
