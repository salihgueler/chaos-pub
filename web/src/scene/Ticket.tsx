import { Html } from "@react-three/drei";
import type { TicketState } from "@chaos-pub/shared";
import { DrinkGlyph } from "./Patron";
import { ROOM } from "./theme";

const RING_R = 26;
const RING_C = 2 * Math.PI * RING_R;

/**
 * The in-flight order on the bar: a cream card with the drink glyph and a thin ring
 * that drains over the visibility timeout (PRD D21). When it comes back a second
 * time the card slides in with "again?".
 */
export function Ticket({ ticket, patronName }: { readonly ticket: TicketState; readonly patronName: string }): React.JSX.Element {
  const remaining = 1 - ticket.visibilityElapsed;
  const danger = remaining < 0.25;
  return (
    <group position={[0.75, ROOM.barHeight + 0.07, -(ROOM.barRadius - 0.05)]}>
      {/* A thin cream card lying on the bar top. */}
      <mesh rotation={[-Math.PI / 2, 0, 0.15]} receiveShadow>
        <planeGeometry args={[0.22, 0.3]} />
        <meshStandardMaterial color="#efe6cf" roughness={0.95} />
      </mesh>
      <Html position={[0, 0.02, 0]} center distanceFactor={4.5} zIndexRange={[20, 10]} style={{ pointerEvents: "none" }}>
        <div className={`ticket ${ticket.receiveCount > 1 ? "ticket--again" : ""} ${danger ? "ticket--danger" : ""}`} aria-label={`ticket for ${patronName}: ${ticket.drink}`}>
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
