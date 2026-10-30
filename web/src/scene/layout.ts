import { ROOM } from "./theme";

/** World position of stool `seat` (0..4, left to right from the bartender's side). */
export function seatPosition(seat: number): readonly [number, number, number] {
  const [lo, hi] = ROOM.stoolSpread;
  const t = (seat + 0.5) / ROOM.stoolCount;
  // Seat 0 is on the bartender's LEFT, which is the camera's left (-x), so angles run PI -> 0.
  const angle = Math.PI * (hi - (hi - lo) * t);
  return [Math.cos(angle) * ROOM.stoolRadius, 0, -Math.sin(angle) * ROOM.stoolRadius];
}

/** Point on the inner bar edge nearest a seat: where the bartender stands to serve. */
export function servePosition(seat: number): readonly [number, number, number] {
  const [x, , z] = seatPosition(seat);
  const r = ROOM.barRadius - ROOM.barWidth / 2 - 0.3;
  const len = Math.hypot(x, z);
  return [(x / len) * r, 0, (z / len) * r];
}

/** Where the bartender stands at the taps: inside the far arc, the middle tap straight ahead within reach. */
export const TAPS_POSITION: readonly [number, number, number] = [-0.42, 0, -(ROOM.barRadius - ROOM.barWidth / 2 - 0.2)];
