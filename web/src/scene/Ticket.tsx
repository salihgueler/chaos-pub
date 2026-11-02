import { Html } from "@react-three/drei";
import type { TicketState } from "@chaos-pub/shared";
import { DrinkGlyph } from "./Patron";
import { servePosition } from "./layout";
import { ROOM } from "./theme";

const RING_R = 26;
const RING_C = 2 * Math.PI * RING_R;

interface Props {
  readonly ticket: TicketState;
  readonly patronName: string;
  /** In the bartender's hand: drawn at their stand, lifted off the bar, with a brass edge. */
  readonly inHand?: boolean;
  readonly stand?: number;
}

/**
 * An order received from the queue (PRD 6.4, D38): a cream card lying on the bar in
 * front of the patron who ordered, with a thin ring that drains over the visibility
 * timeout (D21). Picked up, it rides at the bartender's stand. When it comes back a
 * second time the card slides in with "again?".
 */
export function Ticket({ ticket, patronName, inHand = false, stand = 2 }: Props): React.JSX.Element {
  const remaining = 1 - ticket.visibilityElapsed;
  const danger = remaining < 0.25;
  const [sx, , sz] = servePosition(inHand ? stand : ticket.seat);
  // On the bar top, just outside the inner edge where the bartender stands.
  const len = Math.hypot(sx, sz);
  const r = ROOM.barRadius - ROOM.barWidth / 2 + (inHand ? 0.1 : 0.22);
  const x = (sx / len) * r;
  const z = (sz / len) * r;
  const y = ROOM.barHeight + (inHand ? 0.22 : 0.07);
  return (
    <group position={[x, y, z]} rotation={[0, Math.atan2(x, z), 0]}>
      {!inHand && (
        <mesh rotation={[-Math.PI / 2, 0, 0.15]} receiveShadow>
          <planeGeometry args={[0.22, 0.3]} />
          <meshStandardMaterial color="#efe6cf" roughness={0.95} />
        </mesh>
      )}
      <Html position={[0, 0.02, 0]} center distanceFactor={4.5} zIndexRange={[20, 10]} style={{ pointerEvents: "none" }}>
        <div
          className={`ticket ${ticket.receiveCount > 1 ? "ticket--again" : ""} ${danger ? "ticket--danger" : ""} ${inHand ? "ticket--in-hand" : ""}`}
          aria-label={`${inHand ? "ticket in hand" : "ticket"} for ${patronName}: ${ticket.drink}`}
        >
          <svg className="ticket__ring" width="64" height="64" viewBox="0 0 64 64" aria-hidden="true">
            <circle cx="32" cy="32" r={RING_R} className="ticket__ring-track" />
            <circle
              cx="32"
              cy="32"
              r={RING_R}
              className="ticket__ring-fill"
              strokeDasharray={RING_C}
              strokeDashoffset={RING_C * (1 - remaining)}
              transform="rotate(-90 32 32)"
            />
          </svg>
          <div className="ticket__body">
            <DrinkGlyph drink={ticket.drink} size={22} />
            <div className="ticket__who">{patronName}</div>
          </div>
          {ticket.receiveCount > 1 && <div className="ticket__again">again? ×{ticket.receiveCount}</div>}
        </div>
      </Html>
    </group>
  );
}
