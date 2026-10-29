import { useCallback, useEffect, useRef } from "react";
import type { ClientMessage, ServerMessage } from "@chaos-pub/shared";
import { usePub } from "./store";

function isServerMessage(value: unknown): value is ServerMessage {
  if (typeof value !== "object" || value === null || !("type" in value)) return false;
  const t = (value as { type: unknown }).type;
  return t === "snapshot" || t === "hello" || t === "echo" || t === "error" || t === "event";
}

/** One WebSocket to the back office for the life of the page, with reconnect. */
export function useBackOffice(): (message: ClientMessage) => void {
  const socket = useRef<WebSocket | null>(null);
  const lastEchoSentAt = useRef<number>(0);
  const apply = usePub((s) => s.apply);
  const setConnection = usePub((s) => s.setConnection);

  useEffect(() => {
    let closedByUs = false;
    let retry: ReturnType<typeof setTimeout> | undefined;

    const connect = (): void => {
      const proto = window.location.protocol === "https:" ? "wss" : "ws";
      const ws = new WebSocket(`${proto}://${window.location.host}/ws`);
      socket.current = ws;
      setConnection("connecting");
      ws.onopen = () => {
        setConnection("open");
        if (usePub.getState().booth) ws.send(JSON.stringify({ type: "booth", on: true }));
      };
      ws.onmessage = (ev: MessageEvent<string>) => {
        let parsed: unknown;
        try {
          parsed = JSON.parse(ev.data);
        } catch {
          return;
        }
        if (isServerMessage(parsed)) apply(parsed, parsed.type === "echo" ? lastEchoSentAt.current : undefined);
      };
      ws.onclose = () => {
        setConnection("closed");
        if (!closedByUs) retry = setTimeout(connect, 1000);
      };
    };
    connect();
    return () => {
      closedByUs = true;
      if (retry) clearTimeout(retry);
      socket.current?.close();
    };
  }, [apply, setConnection]);

  return useCallback((message: ClientMessage) => {
    const ws = socket.current;
    if (!ws || ws.readyState !== WebSocket.OPEN) return;
    if (message.type === "echo") lastEchoSentAt.current = Date.now();
    ws.send(JSON.stringify(message));
  }, []);
}
