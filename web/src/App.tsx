import { useEffect } from "react";
import { PubScene } from "./scene/PubScene";
import { Hud } from "./hud/Hud";
import { useBackOffice } from "./backOffice";

export function App(): React.JSX.Element {
  const send = useBackOffice();

  // Keyboard shortcuts (D15). Milestone 1 wires only E for echo.
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.target instanceof HTMLElement && ["INPUT", "TEXTAREA", "BUTTON"].includes(e.target.tagName)) return;
      if (e.key === "e" || e.key === "E") send({ type: "echo", payload: { key: "E", at: Date.now() } });
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [send]);

  return (
    <>
      <PubScene />
      <Hud send={send} />
    </>
  );
}
