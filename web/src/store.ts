import { create } from "zustand";
import type { HelloEvent, ServerMessage, Snapshot } from "@chaos-pub/shared";

export type Connection = "connecting" | "open" | "closed";

interface PubStore {
  readonly connection: Connection;
  readonly hello: HelloEvent | null;
  readonly snapshot: Snapshot | null;
  readonly lastEcho: { readonly payload: unknown; readonly roundTripMs: number } | null;
  readonly lastError: string | null;
  readonly reducedMotion: boolean;
  apply(message: ServerMessage, sentAt?: number): void;
  setConnection(state: Connection): void;
}

export const usePub = create<PubStore>((set) => ({
  connection: "connecting",
  hello: null,
  snapshot: null,
  lastEcho: null,
  lastError: null,
  reducedMotion: typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches,
  setConnection: (connection) => set({ connection }),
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
