import { memo, useState } from "react";
import { Html } from "@react-three/drei";
import type { ReceiptFrame } from "@chaos-pub/shared";
import { DrinkGlyph } from "./Patron";
import { PALETTE, ROOM } from "./theme";

const COLS = 4;
const ROWS = 2;
const FRAME_W = 0.42;
const FRAME_H = 0.5;
const GAP = 0.12;

/**
 * The picture wall on the right (PRD 6.7): eight frames in two rows showing the newest
 * receipts from S3. A corrected receipt (two S3 versions) shows a little tear. Clicking
 * a frame fetches the object through the back office (same origin) and shows it large.
 */
function PolaroidWallInner({ frames }: { readonly frames: readonly ReceiptFrame[] }): React.JSX.Element {
  const [open, setOpen] = useState<{ frame: ReceiptFrame; text: string; presigned: string } | null>(null);
  const halfW = ROOM.width / 2;
  const wallX = halfW - 0.06;
  const baseY = 2.25;
  const baseZ = -1.2;

  const onClick = async (frame: ReceiptFrame): Promise<void> => {
    try {
      const r = await fetch(frame.href);
      setOpen({ frame, text: await r.text(), presigned: r.headers.get("x-presigned-url") ?? "" });
    } catch (e) {
      setOpen({ frame, text: `could not fetch: ${e instanceof Error ? e.message : String(e)}`, presigned: "" });
    }
  };

  return (
    <group>
      {Array.from({ length: COLS * ROWS }, (_, i) => {
        const col = i % COLS;
        const row = Math.floor(i / COLS);
        const z = baseZ + (col - (COLS - 1) / 2) * (FRAME_W + GAP);
        const y = baseY - row * (FRAME_H + GAP);
        const frame = frames[i];
        return (
          <group key={i} position={[wallX, y, z]} rotation={[0, -Math.PI / 2, 0]}>
            {/* Frame and a cream card. */}
            <mesh>
              <boxGeometry args={[FRAME_W, FRAME_H, 0.03]} />
              <meshStandardMaterial color={PALETTE.mahogany} roughness={0.6} />
            </mesh>
            <mesh position={[0, 0, 0.018]} onClick={(e) => { e.stopPropagation(); if (frame) void onClick(frame); }}>
              <planeGeometry args={[FRAME_W - 0.06, FRAME_H - 0.06]} />
              <meshStandardMaterial color={frame ? "#f3ead6" : "#3a2a1f"} roughness={0.95} />
            </mesh>
            {frame && (
              <Html position={[0, 0, 0.03]} transform distanceFactor={1.6} zIndexRange={[5, 0]} style={{ pointerEvents: "none" }}>
                <div className={`polaroid ${frame.corrected ? "polaroid--corrected" : ""}`} aria-hidden="true">
                  <div className="polaroid__top">
                    <DrinkGlyph drink={frame.drink} size={22} />
                    <span className="polaroid__price">{frame.price === 0 ? "free" : `£${frame.price.toFixed(2)}`}</span>
                  </div>
                  <div className="polaroid__who">{frame.patronName}</div>
                  <div className="polaroid__line">bac {frame.bartenderBac}</div>
                  {frame.corrected && <div className="polaroid__tear">corrected</div>}
                </div>
              </Html>
            )}
          </group>
        );
      })}
      {open && (
        <Html fullscreen zIndexRange={[60, 50]}>
          <div className="receipt-modal" role="dialog" aria-label="Receipt" onClick={() => setOpen(null)}>
            <div className="receipt-modal__card" onClick={(e) => e.stopPropagation()}>
              <pre className="receipt-modal__text">{open.text}</pre>
              <div className="receipt-modal__meta">
                <div>
                  <strong>{open.frame.key}</strong>
                  {open.frame.corrected && " · two versions in S3; this is the latest"}
                </div>
                {open.presigned && <div className="receipt-modal__url">presigned GET: {open.presigned.slice(0, 90)}…</div>}
                <div className="receipt-modal__hint">The emulator serves the presigned URL; the back office fetched it because the emulator sends no CORS headers.</div>
              </div>
              <button type="button" className="hud__button" onClick={() => setOpen(null)}>
                Close <kbd>Esc</kbd>
              </button>
            </div>
          </div>
        </Html>
      )}
    </group>
  );
}

/** Re-render only when the frames actually change (keys and corrected flags), not on every 10 Hz snapshot. */
export const PolaroidWall = memo(PolaroidWallInner, (a, b) => a.frames.length === b.frames.length && a.frames.every((f, i) => f.key === b.frames[i]?.key && f.corrected === b.frames[i]?.corrected));
