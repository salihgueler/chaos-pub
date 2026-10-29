/**
 * PRD 6.10: a handful of clips, muted by default, one toggle. Everything is synthesised
 * with the Web Audio API so the repo ships no audio files. Each sound is short and
 * built from one or two oscillators or a noise burst; they are cues, not music.
 */
import type { GameEventKind } from "@chaos-pub/shared";

type Cue = "clink" | "pour" | "break" | "cheer" | "bell" | "thud";

const CUE_FOR_EVENT: Partial<Record<GameEventKind, Cue>> = {
  served: "clink",
  orderTaken: "pour",
  dropped: "break",
  happyHour: "bell",
  settled: "clink",
  slump: "thud",
  wake: "cheer",
};

export class PubSound {
  private ctx: AudioContext | null = null;
  muted = true;

  toggle(): boolean {
    this.muted = !this.muted;
    if (!this.muted) this.ensure();
    return this.muted;
  }

  forEvent(kind: GameEventKind): void {
    const cue = CUE_FOR_EVENT[kind];
    if (cue) this.play(cue);
  }

  private ensure(): AudioContext {
    this.ctx ??= new AudioContext();
    if (this.ctx.state === "suspended") void this.ctx.resume();
    return this.ctx;
  }

  play(cue: Cue): void {
    if (this.muted) return;
    const ctx = this.ensure();
    const t = ctx.currentTime;
    const out = ctx.createGain();
    out.gain.value = 0.18;
    out.connect(ctx.destination);
    switch (cue) {
      case "clink": {
        // Two glasses: a bright sine that decays fast, a second a fifth above.
        for (const [f, d] of [[2093, 0.18], [3136, 0.12]] as const) {
          const o = ctx.createOscillator();
          const g = ctx.createGain();
          o.frequency.value = f;
          g.gain.setValueAtTime(0.6, t);
          g.gain.exponentialRampToValueAtTime(0.001, t + d);
          o.connect(g).connect(out);
          o.start(t);
          o.stop(t + d);
        }
        return;
      }
      case "pour": {
        // Filtered noise rising in pitch for a second, like a tap filling a glass.
        const src = noise(ctx, 1.0);
        const f = ctx.createBiquadFilter();
        f.type = "bandpass";
        f.Q.value = 2;
        f.frequency.setValueAtTime(400, t);
        f.frequency.linearRampToValueAtTime(1400, t + 1.0);
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.0, t);
        g.gain.linearRampToValueAtTime(0.5, t + 0.1);
        g.gain.linearRampToValueAtTime(0.0, t + 1.0);
        src.connect(f).connect(g).connect(out);
        src.start(t);
        return;
      }
      case "break": {
        // A noise burst with a high-pass sweep down: glass on a floor.
        const src = noise(ctx, 0.6);
        const f = ctx.createBiquadFilter();
        f.type = "highpass";
        f.frequency.setValueAtTime(5000, t);
        f.frequency.exponentialRampToValueAtTime(800, t + 0.5);
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.9, t);
        g.gain.exponentialRampToValueAtTime(0.001, t + 0.6);
        src.connect(f).connect(g).connect(out);
        src.start(t);
        return;
      }
      case "bell": {
        // Happy hour bell: a struck tone with a long tail and a shimmer.
        for (const [f, d, a] of [[880, 1.6, 0.7], [1760, 1.0, 0.3], [2640, 0.6, 0.15]] as const) {
          const o = ctx.createOscillator();
          const g = ctx.createGain();
          o.frequency.value = f;
          g.gain.setValueAtTime(a, t);
          g.gain.exponentialRampToValueAtTime(0.001, t + d);
          o.connect(g).connect(out);
          o.start(t);
          o.stop(t + d);
        }
        return;
      }
      case "cheer": {
        // A quick rising chord, the room reacting.
        [523, 659, 784].forEach((f, i) => {
          const o = ctx.createOscillator();
          const g = ctx.createGain();
          o.type = "triangle";
          o.frequency.value = f;
          const s = t + i * 0.06;
          g.gain.setValueAtTime(0.0001, s);
          g.gain.exponentialRampToValueAtTime(0.4, s + 0.03);
          g.gain.exponentialRampToValueAtTime(0.001, s + 0.5);
          o.connect(g).connect(out);
          o.start(s);
          o.stop(s + 0.5);
        });
        return;
      }
      case "thud": {
        // The slump: a low sine drop.
        const o = ctx.createOscillator();
        const g = ctx.createGain();
        o.frequency.setValueAtTime(140, t);
        o.frequency.exponentialRampToValueAtTime(45, t + 0.35);
        g.gain.setValueAtTime(0.9, t);
        g.gain.exponentialRampToValueAtTime(0.001, t + 0.4);
        o.connect(g).connect(out);
        o.start(t);
        o.stop(t + 0.4);
        return;
      }
    }
  }
}

function noise(ctx: AudioContext, seconds: number): AudioBufferSourceNode {
  const buffer = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * seconds), ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  const src = ctx.createBufferSource();
  src.buffer = buffer;
  return src;
}

export const sound = new PubSound();
