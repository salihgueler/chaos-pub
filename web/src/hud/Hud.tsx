import { Fragment, useEffect, useState } from "react";
import type { ClientMessage } from "@chaos-pub/shared";
import { DRINKS, PRICES, type Drink } from "@chaos-pub/shared";
import { clockLabel, usePub } from "../store";
import { DrinkGlyph } from "../scene/Patron";
import type { ClosingSummary } from "@chaos-pub/shared";

const OFFER_KEYS: Readonly<Record<Drink, string>> = { beer: "1", wine: "2", cola: "3", water: "4" };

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
  const muted = usePub((s) => s.muted);
  const toggleMute = usePub((s) => s.toggleMute);
  const boothOn = snapshot?.booth?.on ?? false;

  // Toasts fade on their own.
  useEffect(() => {
    if (toasts.length === 0) return;
    const oldest = toasts[0];
    if (!oldest) return;
    const timer = setTimeout(() => dismissToast(oldest.id), 3500);
    return () => clearTimeout(timer);
  }, [toasts, dismissToast]);

  const slumped = snapshot?.bartender.slumped ?? false;
  const ready = connection === "open" && snapshot !== null && !snapshot.nightOver && !slumped;
  const idle = snapshot?.bartender.action === "idle";
  const offer = snapshot?.closing ? null : (snapshot?.offer ?? null);
  const closed = snapshot?.closing !== null && snapshot?.closing !== undefined;
  const ticket = snapshot?.ticket ?? null;
  const stand = snapshot?.bartender.stand ?? 2;
  // D38: the buttons act on the patron in front of the bartender.
  const front = snapshot?.patrons.find((p) => p.seat === stand && p.mood !== "leaving") ?? null;
  const railHere = snapshot?.rail.some((k) => front !== null && k.patronId === front.id) ?? false;
  const serveHere = ticket !== null && front !== null && ticket.patronId === front.id;
  const payHere = front?.wantsToPay ?? false;
  const bac = snapshot?.bartender.bac ?? 0;

  return (
    <div className="hud">
      {/* The closing card covers the whole view, so the panels under it come down with it. */}
      {!closed && (
      <>
      <section className="hud__panel hud__panel--top-left" aria-label="Clock and till">
        <div className="hud__clock">{snapshot ? clockLabel(snapshot.clockMinutes) : "--:--"}</div>
        <div className="hud__till">
          <span className="hud__till-label">till</span>£{(snapshot?.till ?? 0).toFixed(2)}
        </div>
        {snapshot?.nightOver && <div className="hud__closed">Closing time</div>}
      </section>

      <section className="hud__panel hud__panel--top-right" aria-label="Back office">
        <div className={`hud__status hud__status--${connection}`}>
          <span className="hud__dot" aria-hidden="true" />
          {connection === "open" ? "connected" : connection}
          {boothOn && !snapshot?.closing && (
            <span className="hud__chip" title="Autopilot bartender; a new night starts 15 s after closing (?booth=1)">
              booth
            </span>
          )}
        </div>
        {hello && <div className="hud__meta">AWS Emulator {hello.emulator.build} on :{hello.emulator.port}</div>}
        {snapshot && (
          <div className="hud__meta" title="ApproximateNumberOfMessages / NotVisible on the orders queue">
            <span className="hud__meta-num">{snapshot.queueDepth}</span> waiting · <span className="hud__meta-num">{snapshot.queueInFlight}</span> in flight
          </div>
        )}
      </section>

      <aside className="hud__panel hud__panel--bac" aria-label="Bartender blood alcohol">
        <div className="hud__panel-title">BAC</div>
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

      <aside className="hud__panel hud__panel--metrics" aria-label="Scoreboard, read from CloudWatch">
        <div className="hud__panel-title" title="GetMetricStatistics sums over the last minute; the in-memory count is in brackets when it differs">
          CloudWatch <span className={`inspector-dot inspector-dot--${snapshot?.cloudwatch.alarm ?? "UNKNOWN"}`} aria-label={`inspector ${snapshot?.cloudwatch.alarm ?? "unknown"}`} />
        </div>
        <dl className="metrics">
          {(
            [
              ["served", "DrinksServed", snapshot?.metrics.drinksServed ?? 0],
              ["again", "Redeliveries", snapshot?.metrics.redeliveries ?? 0],
              ["spills", "Spills", snapshot?.metrics.spills ?? 0],
              ["walked out", "Walkouts", snapshot?.metrics.walkouts ?? 0],
              ["tabs", "TabsSettled", snapshot?.metrics.tabsSettled ?? 0],
            ] as const
          ).map(([label, metric, local]) => {
            const cw = snapshot?.cloudwatch.lastMinute?.[metric];
            return (
              <Fragment key={metric}>
                <dt>{label}</dt>
                <dd>
                  {local}
                  {cw !== undefined && <span className="metrics__cw" title="last minute, from CloudWatch">{cw > 0 ? ` +${cw}` : ""}</span>}
                </dd>
              </Fragment>
            );
          })}
        </dl>
        {snapshot?.cloudwatch.alarm === "ALARM" && <div className="metrics__alarm">Inspector: too many walkouts</div>}
      </aside>
      </>
      )}

      {snapshot?.happyHour.active && !closed && (
        <div className="happy" role="status">
          Happy hour · ales and wine half price until {clockLabel(snapshot.happyHour.endsAt)}
        </div>
      )}

      {snapshot?.closing && <Closing summary={snapshot.closing} nextNightIn={snapshot.booth?.on ? snapshot.booth.nextNightIn : null} />}

      {offer && (
        <section className="hud__panel offer" aria-label={`${offer.patronName} offers you a drink`} role="dialog">
          <div className="offer__line">
            <strong>{offer.patronName}:</strong> "Go on, have one for yourself."
          </div>
          <div className="offer__drinks">
            {DRINKS.map((d) => (
              <button key={d} type="button" className="hud__button hud__button--offer" disabled={slumped} onClick={() => send({ type: "answerOffer", drink: d })}>
                <DrinkGlyph drink={d} size={18} />
                {d} <kbd>{OFFER_KEYS[d]}</kbd>
              </button>
            ))}
          </div>
          <div className="offer__hint">Beer +15, wine +25, cola 0, water -20. Water is also free at any time (W). You cannot say no.</div>
        </section>
      )}

      {slumped && !closed && (
        <div className="slump" role="status">
          <div className="slump__zzz" aria-hidden="true">zzz</div>
          <div>The bartender is face down on the bar. {Math.ceil(snapshot?.bartender.slumpRemaining ?? 0)}s. Orders keep coming.</div>
          <button type="button" className="hud__button" onClick={() => send({ type: "drinkWater" })}>
            Water, now <kbd>W</kbd>
          </button>
        </div>
      )}

      {!closed && (
      <section className="hud__panel hud__panel--bottom actions" aria-label="Bartender actions">
        <button type="button" className="hud__button hud__button--quiet" disabled={!ready || !idle || stand === 0} onClick={() => send({ type: "move", dir: -1 })} aria-label="Move left one stool">
          <kbd>◀</kbd>
        </button>
        <button type="button" className="hud__button hud__button--quiet" disabled={!ready || !idle || stand === 4} onClick={() => send({ type: "move", dir: 1 })} aria-label="Move right one stool">
          <kbd>▶</kbd>
        </button>
        <button type="button" className="hud__button" disabled={!ready || !idle || !railHere || ticket !== null} onClick={() => send({ type: "pickUp" })} title={railHere ? `Pick up ${front?.name ?? ""}'s ticket` : "Stand in front of a ticket on the bar"}>
          Pick up <kbd>Space</kbd>
        </button>
        <button type="button" className="hud__button" disabled={!ready || !idle || !(serveHere || payHere)} onClick={() => send({ type: "act" })} title={serveHere ? `Serve ${front?.name ?? ""}` : payHere ? `Settle ${front?.name ?? ""}'s tab` : "Serve the patron in front if their ticket is in your hand, or settle them if they hold a bill"}>
          {payHere && !serveHere ? "Settle" : "Serve"}
          {front && (serveHere || payHere) ? ` ${front.name}` : ""} <kbd>Enter</kbd>
        </button>
        <span className="actions__divider" aria-hidden="true" />
        <button type="button" className="hud__button hud__button--quiet" disabled={connection !== "open" || !idle} onClick={() => send({ type: "drinkWater" })} title={`Water: BAC -20, costs 2 seconds. Prices: beer £${PRICES.beer.toFixed(2)}, wine £${PRICES.wine.toFixed(2)}, cola £${PRICES.cola.toFixed(2)}.`}>
          Water <kbd>W</kbd>
        </button>
        <button
          type="button"
          className="hud__button hud__button--quiet"
          disabled={!ready || (snapshot?.happyHour.used ?? false)}
          onClick={() => send({ type: "happyHour" })}
          title={snapshot?.happyHour.used ? "Already rung tonight" : "Once a night: a free round for everyone, half price for an hour"}
        >
          Happy hour <kbd>H</kbd>
        </button>
        <button type="button" className="hud__button hud__button--quiet hud__button--icon" onClick={toggleMute} aria-pressed={!muted} aria-label={muted ? "Sound off, press M to turn on" : "Sound on, press M to mute"} title="Clinks, pours, a glass breaking, the happy hour bell. Off by default.">
          <SoundGlyph muted={muted} />
          <kbd>M</kbd>
        </button>
      </section>
      )}

      {!closed && (
      <div className="toasts" aria-live="polite">
        {toasts.map((t) => (
          <div key={t.id} className={`toast toast--${t.kind}`}>
            {t.text}
          </div>
        ))}
        {lastError && <div className="toast toast--error" role="alert">{lastError}</div>}
      </div>
      )}
    </div>
  );
}

function SoundGlyph({ muted }: { readonly muted: boolean }): React.JSX.Element {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M4 10v4h3l4 4V6L7 10z" />
      {muted ? <path d="M16 9l5 6M21 9l-5 6" /> : <path d="M15.5 8.5a5 5 0 0 1 0 7M18.5 5.5a9 9 0 0 1 0 13" />}
    </svg>
  );
}


/** PRD 6.9: the closing screen with the score and one line about the emulator, details on a toggle. */
function Closing({ summary, nextNightIn }: { readonly summary: ClosingSummary; readonly nextNightIn: number | null }): React.JSX.Element {
  const [details, setDetails] = useState(false);
  const f = summary.fidelity;
  return (
    <div className="closing" role="dialog" aria-label="Closing time">
      <div className="closing__card">
        <h1 className="closing__title">Time, ladies and gentlemen</h1>
        <div className="closing__score">
          <span className="closing__score-label">Score</span>
          <span className="closing__score-value">{summary.score.toFixed(2)}</span>
        </div>
        <dl className="closing__rows">
          <dt>Till</dt>
          <dd>£{summary.till.toFixed(2)}</dd>
          <dt>Breakages</dt>
          <dd>-£{summary.breakages.toFixed(2)}</dd>
          <dt>Left without paying</dt>
          <dd>{summary.leftWithoutPaying}{summary.walkouts === 0 && <span className="closing__bonus"> · +£20.00 bonus</span>}</dd>
          <dt>Receipts on the wall</dt>
          <dd>{summary.receiptsOnWall}</dd>
          <dt>Orders drained at close</dt>
          <dd>
            {summary.drained} <span className="closing__muted">({summary.drainedBy === "purge" ? "PurgeQueue" : "receive-and-delete"})</span>
          </dd>
          <dt>Tabs settled at the door</dt>
          <dd>{summary.openTabsSettled}</dd>
        </dl>
        <div className="closing__fidelity">
          Ran on AWS Emulator {f.build}: {f.matched} of {f.total} behaviours matched AWS.
          <button type="button" className="closing__toggle" onClick={() => setDetails((d) => !d)} aria-expanded={details}>
            {details ? "hide details" : "details"}
          </button>
        </div>
        {details && (
          <ol className="fidelity">
            {f.items.map((item) => (
              <li key={item.id} className={`fidelity__item fidelity__item--${item.verdict}`}>
                <span className="fidelity__mark" aria-hidden="true">{item.verdict === "matches" ? "✓" : item.verdict === "unverified" ? "?" : "✗"}</span>
                <span className="fidelity__title">{item.title}</span>
                <span className="fidelity__verdict">{item.verdict}</span>
                <span className="fidelity__note">{item.note}</span>
              </li>
            ))}
          </ol>
        )}
        <div className="closing__hint">
          {nextNightIn !== null ? `Booth mode: a new night opens in ${nextNightIn}s.` : "Restart the back office for another night (npm run night -- --seed N), or add ?booth=1 to let it run itself."}
        </div>
      </div>
    </div>
  );
}
