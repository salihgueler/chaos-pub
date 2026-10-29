import { useState } from "react";
import type { ClientMessage } from "@chaos-pub/shared";
import { clockLabel, usePub } from "../store";

interface Props {
  readonly send: (message: ClientMessage) => void;
}

export function Hud({ send }: Props): React.JSX.Element {
  const connection = usePub((s) => s.connection);
  const hello = usePub((s) => s.hello);
  const snapshot = usePub((s) => s.snapshot);
  const lastEcho = usePub((s) => s.lastEcho);
  const lastError = usePub((s) => s.lastError);
  const [echoCount, setEchoCount] = useState(0);

  const till = snapshot?.till ?? 0;

  return (
    <div className="hud" aria-live="polite">
      <section className="hud__panel hud__panel--top-left" aria-label="Clock and till">
        <div className="hud__clock">{snapshot ? clockLabel(snapshot.clockMinutes) : "--:--"}</div>
        <div className="hud__till">£{till.toFixed(2)}</div>
      </section>

      <section className="hud__panel hud__panel--top-right" aria-label="Back office">
        <div className={`hud__status hud__status--${connection}`}>
          <span className="hud__dot" aria-hidden="true" />
          {connection === "open" ? "connected" : connection}
        </div>
        {hello && (
          <div className="hud__meta">
            AWS Emulator {hello.emulator.build} on :{hello.emulator.port} · {hello.resources.length} resources
          </div>
        )}
      </section>

      <section className="hud__panel hud__panel--bottom" aria-label="Milestone 1 checks">
        <button
          type="button"
          className="hud__button"
          disabled={connection !== "open"}
          onClick={() => {
            setEchoCount((n) => n + 1);
            send({ type: "echo", payload: { n: echoCount + 1, at: Date.now() } });
          }}
        >
          Echo <kbd>E</kbd>
        </button>
        <span className="hud__hint">
          {lastEcho ? `echo #${(lastEcho.payload as { n?: number }).n ?? "?"} back in ${lastEcho.roundTripMs} ms` : "WebSocket echo test"}
        </span>
        {lastError && <span className="hud__error" role="alert">{lastError}</span>}
      </section>

      {hello && (
        <details className="hud__panel hud__panel--resources">
          <summary>Resources created by bootstrap</summary>
          <ul>
            {hello.resources.map((r) => (
              <li key={r.arn || r.name}>
                <span className="hud__kind">{r.kind}</span> {r.name}
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}
