import { create } from "zustand";
import type { GameEvent, HelloEvent, ServerMessage, Snapshot } from "@chaos-pub/shared";
import { sound } from "./sound";

export type Connection = "connecting" | "open" | "closed";

export interface Toast extends GameEvent {
  readonly id: number;
}

interface PubStore {
  readonly connection: Connection;
  readonly hello: HelloEvent | null;
  readonly snapshot: Snapshot | null;
  readonly lastEcho: { readonly payload: unknown; readonly roundTripMs: number } | null;
  readonly lastError: string | null;
  readonly toasts: readonly Toast[];
  readonly reducedMotion: boolean;
  readonly muted: boolean;
  readonly booth: boolean;
  apply(message: ServerMessage, sentAt?: number): void;
  setConnection(state: Connection): void;
  dismissToast(id: number): void;
  toggleMute(): void;
}

let toastSeq = 0;
const TOAST_LIMIT = 4;

export const usePub = create<PubStore>((set) => ({
  connection: "connecting",
  hello: null,
  snapshot: null,
  lastEcho: null,
  lastError: null,
  toasts: [],
  reducedMotion: typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches,
  muted: true,
  booth: typeof window !== "undefined" && new URLSearchParams(window.location.search).get("booth") === "1",
  setConnection: (connection) => set({ connection }),
  toggleMute: () => set({ muted: sound.toggle() }),
  dismissToast: (id) => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),
  apply: (message, sentAt) => {
    switch (message.type) {
      case "snapshot":
        set({ snapshot: message });
        return;
      case "hello":
        set({ hello: message, lastError: null });
        return;
      case "echo":
        set({ lastEcho: { payload: message.payload, roundTripMs: sentAt ? Date.now() - sentAt : 0 } });
        return;
      case "error":
        set({ lastError: message.message });
        return;
      case "event": {
        sound.forEvent(message.kind);
        toastSeq += 1;
        const toast: Toast = { ...message, id: toastSeq };
        set((s) => ({ toasts: [...s.toasts, toast].slice(-TOAST_LIMIT) }));
        return;
      }
    }
  },
}));

/** Pub clock as "HH:MM" from minutes since 18:00. */
export function clockLabel(minutes: number): string {
  const total = (18 * 60 + minutes) % (24 * 60);
  const h = Math.floor(total / 60);
  const m = total % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}
