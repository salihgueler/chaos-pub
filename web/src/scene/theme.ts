/** Palette from PRD section 3, one place. */
export const PALETTE = {
  mahogany: "#4a2a1c",
  brass: "#b8893a",
  panelling: "#3b2316",
  ceiling: "#1f4a4a",
  cushion: "#2f4a2e",
  cream: "#d9cbb0",
  floor: "#2a1c14",
  barTop: "#5a3524",
  mirror: "#7d8a8f",
  chalkboard: "#1e2320",
  pendantAmber: "#f2a93b",
  pendantGreen: "#4f8a5b",
  pendantRed: "#b8413a",
  pendantCream: "#efe2c3",
} as const;

/**
 * Scene measurements in metres. World axes: +x right, +y up, +z toward the camera.
 * The bar is a horseshoe centred on the origin: its far arc bulges to -z (where the
 * stools are) and its two straight returns run from z=0 to z=+returnLength.
 * The camera sits inside the horseshoe near the open end, looking out at the stools.
 */
export const ROOM = {
  width: 6.0,
  depth: 7.2,
  height: 3.4,
  barRadius: 1.75, // centreline of the curved far side
  barWidth: 0.6,
  barHeight: 1.1,
  returnLength: 1.3,
  stoolCount: 5,
  stoolRadius: 2.45, // just outside the bar front
  stoolSpread: [0.2, 0.8] as const, // fraction of the half circle the stools occupy
  pendant: { bulbHeight: 2.35, z: -0.9, x: 1.15, bottomRadius: 0.34, shadeHeight: 0.34 },
  camera: { position: [0.25, 1.85, 2.3] as const, lookAt: [0, 1.25, -2.3] as const, fov: 50 },
} as const;
