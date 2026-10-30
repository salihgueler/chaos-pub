import { useMemo } from "react";
import * as THREE from "three";

/**
 * Procedural textures drawn on a canvas at startup, so the pub has grain and wear
 * without shipping image files. Each builder is deterministic for a given seed.
 */

function rng(seed: number): () => number {
  let s = seed >>> 0 || 1;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 0x100000000;
  };
}

function canvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const ctx = c.getContext("2d");
  if (!ctx) throw new Error("2d canvas unavailable");
  return [c, ctx];
}

function finish(c: HTMLCanvasElement, repeat: [number, number]): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(c);
  t.wrapS = THREE.RepeatWrapping;
  t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(repeat[0], repeat[1]);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

/** Long grain along x: a base tone with darker streaks and a few knots. */
export function woodTexture(base: string, streak: string, seed: number, repeat: [number, number] = [1, 1]): THREE.CanvasTexture {
  const r = rng(seed);
  const [c, ctx] = canvas(512, 512);
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, 512, 512);
  ctx.globalAlpha = 0.18;
  ctx.strokeStyle = streak;
  for (let i = 0; i < 160; i++) {
    const y = r() * 512;
    const wobble = (r() - 0.5) * 18;
    ctx.lineWidth = 0.6 + r() * 2.2;
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.bezierCurveTo(170, y + wobble, 340, y - wobble, 512, y + (r() - 0.5) * 6);
    ctx.stroke();
  }
  ctx.globalAlpha = 0.12;
  for (let i = 0; i < 4; i++) {
    const x = r() * 512;
    const y = r() * 512;
    for (let k = 5; k > 0; k--) {
      ctx.beginPath();
      ctx.ellipse(x, y, k * 7, k * 3.2, 0.2, 0, Math.PI * 2);
      ctx.stroke();
    }
  }
  ctx.globalAlpha = 1;
  return finish(c, repeat);
}

/** Floorboards: planks along x with staggered joints and a shadow line between them. */
export function plankTexture(base: string, streak: string, gapColour: string, seed: number, repeat: [number, number]): THREE.CanvasTexture {
  const r = rng(seed);
  const [c, ctx] = canvas(1024, 1024);
  const rows = 8;
  const rowH = 1024 / rows;
  for (let row = 0; row < rows; row++) {
    const shade = 0.9 + r() * 0.2;
    ctx.fillStyle = base;
    ctx.fillRect(0, row * rowH, 1024, rowH);
    ctx.globalAlpha = 1 - shade + 0.1;
    ctx.fillStyle = "#000";
    ctx.fillRect(0, row * rowH, 1024, rowH);
    ctx.globalAlpha = 0.16;
    ctx.strokeStyle = streak;
    for (let i = 0; i < 26; i++) {
      const y = row * rowH + r() * rowH;
      ctx.lineWidth = 0.6 + r() * 1.6;
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.bezierCurveTo(300, y + (r() - 0.5) * 8, 700, y - (r() - 0.5) * 8, 1024, y);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
    // Plank ends.
    const joint = r() * 1024;
    ctx.fillStyle = gapColour;
    ctx.fillRect(joint, row * rowH, 3, rowH);
    ctx.fillRect(0, row * rowH, 1024, 3);
  }
  return finish(c, repeat);
}

/** Aged plaster: soft blotches and a faint vignette, so the upper walls stop reading as a flat fill. */
export function plasterTexture(base: string, blotch: string, seed: number, repeat: [number, number]): THREE.CanvasTexture {
  const r = rng(seed);
  const [c, ctx] = canvas(512, 512);
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, 512, 512);
  ctx.fillStyle = blotch;
  for (let i = 0; i < 90; i++) {
    ctx.globalAlpha = 0.02 + r() * 0.05;
    ctx.beginPath();
    ctx.ellipse(r() * 512, r() * 512, 30 + r() * 120, 20 + r() * 80, r() * Math.PI, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
  return finish(c, repeat);
}

/** Vertical tongue-and-groove panelling. */
export function panelTexture(base: string, streak: string, groove: string, seed: number, repeat: [number, number]): THREE.CanvasTexture {
  const r = rng(seed);
  const [c, ctx] = canvas(512, 512);
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, 512, 512);
  const boards = 6;
  const w = 512 / boards;
  for (let b = 0; b < boards; b++) {
    ctx.globalAlpha = 0.08 * r();
    ctx.fillStyle = "#000";
    ctx.fillRect(b * w, 0, w, 512);
    ctx.globalAlpha = 0.16;
    ctx.strokeStyle = streak;
    for (let i = 0; i < 18; i++) {
      const x = b * w + r() * w;
      ctx.lineWidth = 0.6 + r() * 1.4;
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.bezierCurveTo(x + (r() - 0.5) * 6, 170, x - (r() - 0.5) * 6, 340, x, 512);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
    ctx.fillStyle = groove;
    ctx.fillRect(b * w, 0, 3, 512);
  }
  return finish(c, repeat);
}

/** Memoised set of every texture the room uses; built once per mount. */
export interface PubTextures {
  readonly barTop: THREE.CanvasTexture;
  readonly barFront: THREE.CanvasTexture;
  readonly floor: THREE.CanvasTexture;
  readonly panelling: THREE.CanvasTexture;
  readonly plaster: THREE.CanvasTexture;
  readonly ceiling: THREE.CanvasTexture;
}

export function usePubTextures(): PubTextures {
  return useMemo(
    () => ({
      barTop: woodTexture("#3e2416", "#1c0e08", 11, [3, 3]),
      barFront: panelTexture("#3a2317", "#1a0d08", "#140905", 12, [6, 1]),
      floor: plankTexture("#3a2a1e", "#1e130c", "#140c08", 13, [1.5, 1.8]),
      panelling: panelTexture("#35200f", "#1a0d06", "#120804", 14, [4, 1]),
      plaster: plasterTexture("#b9a27e", "#8a7050", 15, [2, 1]),
      ceiling: plankTexture("#1b3f3f", "#0d2525", "#0a1c1c", 16, [1, 4]),
    }),
    [],
  );
}
