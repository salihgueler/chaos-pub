import { useEffect } from "react";
import type { ClientMessage } from "@chaos-pub/shared";
import { clockLabel, usePub } from "../store";

interface Props {
  readonly send: (message: ClientMessage) => void;
}

const BANDS = [
  { label: "wasted", from: 85 },
  { label: "drunk", from: 60 },
  { label: "tipsy", from: 30 },
  { label: "sober", from: 0 },
] as const;

export function Hud({ send }: Props): React.JSX.Element {
  const connection = usePub((s) => s.connection);
  const hello = usePub((s) => s.hello);
  const snapshot = usePub((s) => s.snapshot);
  const lastError = usePub((s) => s.lastError);
  const toasts = usePub((s) => s.toasts);
  const dismissToast = usePub((s) => s.dismissToast);

  // Toasts fade on their own.
  useEffect(() => {
    if (toasts.length === 0) return;
    const oldest = toasts[0];
    if (!oldest) return;
    const timer = setTimeout(() => dismissToast(oldest.id), 3500);
    return () => clearTimeout(timer);
  }, [toasts, dismissToast]);

  const ready = connection === "open" && snapshot !== null && !snapshot.nightOver;
  const idle = snapshot?.bartender.action === "idle";
  const ticket = snapshot?.ticket ?? null;
  const payer = snapshot?.patrons.find((p) => p.wantsToPay) ?? null;
  const bac = snapshot?.bartender.bac ?? 0;

  return (
    <div className="hud">
      <section className="hud__panel hud__panel--top-left" aria-label="Clock and till">
        <div className="hud__clock">{snapshot ? clockLabel(snapshot.clockMinutes) : "--:--"}</div>
        <div className="hud__till">£{(snapshot?.till ?? 0).toFixed(2)}</div>
        {snapshot?.nightOver && <div className="hud__closed">Closing time</div>}
      </section>

      <section className="hud__panel hud__panel--top-right" aria-label="Back office">
        <div className={`hud__status hud__status--${connection}`}>
          <span className="hud__dot" aria-hidden="true" />
          {connection === "open" ? "connected" : connection}
        </div>
        {hello && (
          <div className="hud__meta">
            AWS Emulator {hello.emulator.build} on :{hello.emulator.port}
          </div>
        )}
        {snapshot && (
          <div className="hud__meta" title="ApproximateNumberOfMessages / NotVisible on the orders queue">
            queue {snapshot.queueDepth} waiting · {snapshot.queueInFlight} in flight
          </div>
        )}
      </section>

      <aside className="hud__panel hud__panel--bac" aria-label="Bartender blood alcohol">
        <div className="bac">
          <div className="bac__track" role="meter" aria-valuemin={0} aria-valuemax={100} aria-valuenow={bac} aria-label="BAC">
            <div className={`bac__fill bac__fill--${snapshot?.bartender.band ?? "sober"}`} style={{ height: `${bac}%` }} />
          </div>
          <ol className="bac__bands">
            {BANDS.map((b) => (
              <li key={b.label} className={snapshot?.bartender.band === b.label ? "bac__band bac__band--active" : "bac__band"}>
                {b.label}
              </li>
            ))}
          </ol>
        </div>
        <div className="bac__value">{bac}</div>
      </aside>

      <aside className="hud__panel hud__panel--metrics" aria-label="Scoreboard">
        <dl className="metrics">
          <dt>served</dt>
          <dd>{snapshot?.metrics.drinksServed ?? 0}</dd>
          <dt>again</dt>
          <dd>{snapshot?.metrics.redeliveries ?? 0}</dd>
          <dt>walked out</dt>
          <dd>{snapshot?.metrics.walkouts ?? 0}</dd>
          <dt>tabs</dt>
          <dd>{snapshot?.metrics.tabsSettled ?? 0}</dd>
        </dl>
      </aside>

      <section className="hud__panel hud__panel--bottom actions" aria-label="Bartender actions">
        <button type="button" className="hud__button" disabled={!ready || !idle || ticket !== null} onClick={() => send({ type: "takeOrder" })}>
          Take order <kbd>Space</kbd>
        </button>
        <button type="button" className="hud__button" disabled={!ready || !idle || ticket === null} onClick={() => ticket && send({ type: "serve", patronId: ticket.patronId })}>
          Serve <kbd>Enter</kbd>
        </button>
        <button type="button" className="hud__button" disabled={!ready || !payer} onClick={() => payer && send({ type: "settle", patronId: payer.id })} title={payer ? `Settle ${payer.name}'s tab` : "Nobody is asking for the bill"}>
          Settle{payer ? ` ${payer.name}` : ""} <kbd>click</kbd>
        </button>
        <button type="button" className="hud__button hud__button--quiet" disabled={!ready || !idle} onClick={() => send({ type: "drinkWater" })}>
          Water <kbd>W</kbd>
        </button>
        <button type="button" className="hud__button hud__button--quiet" disabled title="Milestone 4">
          Happy hour <kbd>H</kbd>
        </button>
        <button type="button" className="hud__button hud__button--quiet" disabled title="Milestone 5">
          Mute <kbd>M</kbd>
        </button>
      </section>

      <div className="toasts" aria-live="polite">
        {toasts.map((t) => (
          <div key={t.id} className={`toast toast--${t.kind}`}>
            {t.text}
          </div>
        ))}
        {lastError && <div className="toast toast--error" role="alert">{lastError}</div>}
      </div>
    </div>
  );
}
