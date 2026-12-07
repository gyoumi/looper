"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Loop, LoopMessage } from "@/lib/types";

export function useLoops(): {
  loops: Loop[];
  connected: boolean;
  now: number;
  status: string;
  droppedCount: number;
  onStop: (conversationId: string) => Promise<void>;
  onRounds: (conversationId: string, maxRounds: number | null) => Promise<void>;
  onInterval: (conversationId: string, minIntervalSeconds: number) => Promise<void>;
  onNextFire: (conversationId: string, nextFireAt: number | null) => Promise<void>;
  onPrompt: (conversationId: string, prompt: string) => Promise<void>;
} {
  const [loops, setLoops] = useState<Loop[]>([]);
  const [live, setLive] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const loopsRef = useRef<Loop[]>([]);
  loopsRef.current = loops;

  const refresh = useCallback(async () => {
    const response = await fetch("/api/loops");
    if (!response.ok) {
      return;
    }
    const body = (await response.json()) as { loops?: Loop[] };
    setLoops(body.loops ?? []);
    setLoaded(true);
  }, []);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    void refresh();
    const timer = window.setInterval(() => {
      if (!live) {
        void refresh();
      }
    }, 3000);
    return () => window.clearInterval(timer);
  }, [live, refresh]);

  useEffect(() => {
    let closed = false;
    let socket: WebSocket | null = null;
    let retry: number | undefined;
    let delay = 500;

    const connect = () => {
      if (closed) {
        return;
      }
      const protocol = window.location.protocol === "https:" ? "wss" : "ws";
      socket = new WebSocket(`${protocol}://${window.location.host}/ws`);
      socket.onopen = () => {
        delay = 500;
        setLive(true);
      };
      socket.onmessage = (event) => {
        const message = JSON.parse(event.data as string) as LoopMessage;
        if (message.type === "snapshot") {
          setLoops(message.loops);
          setLoaded(true);
        }
      };
      socket.onclose = () => {
        setLive(false);
        if (!closed) {
          retry = window.setTimeout(connect, delay);
          delay = Math.min(delay * 2, 8000);
        }
      };
    };

    connect();
    return () => {
      closed = true;
      window.clearTimeout(retry);
      socket?.close();
    };
  }, []);

  const onStop = useCallback(async (conversationId: string) => {
    await fetch(`/api/loops/${encodeURIComponent(conversationId)}`, {
      method: "DELETE",
    });
    await refresh();
  }, [refresh]);

  const onRounds = useCallback(
    async (conversationId: string, maxRounds: number | null) => {
      const current = loopsRef.current.find(
        (loop) => loop.conversationId === conversationId,
      );
      if (current && current.maxRounds === maxRounds) {
        return;
      }
      await fetch(`/api/loops/${encodeURIComponent(conversationId)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ maxRounds }),
      });
      await refresh();
    },
    [refresh],
  );

  const onInterval = useCallback(
    async (conversationId: string, minIntervalSeconds: number) => {
      const current = loopsRef.current.find(
        (loop) => loop.conversationId === conversationId,
      );
      if (
        current &&
        current.minIntervalSeconds === minIntervalSeconds &&
        current.nextFireAt === null
      ) {
        return;
      }
      await fetch(`/api/loops/${encodeURIComponent(conversationId)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ minIntervalSeconds, nextFireAt: null }),
      });
      await refresh();
    },
    [refresh],
  );

  const onNextFire = useCallback(
    async (conversationId: string, nextFireAt: number | null) => {
      const current = loopsRef.current.find(
        (loop) => loop.conversationId === conversationId,
      );
      if (current && current.nextFireAt === nextFireAt) {
        return;
      }
      await fetch(`/api/loops/${encodeURIComponent(conversationId)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ nextFireAt }),
      });
      await refresh();
    },
    [refresh],
  );

  const onPrompt = useCallback(
    async (conversationId: string, prompt: string) => {
      const current = loopsRef.current.find(
        (loop) => loop.conversationId === conversationId,
      );
      if (current && current.prompt === prompt) {
        return;
      }
      await fetch(`/api/loops/${encodeURIComponent(conversationId)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ prompt }),
      });
      await refresh();
    },
    [refresh],
  );

  const status = useMemo(() => {
    if (!loaded && !live) {
      return "Reconnecting";
    }
    if (loops.length === 0) {
      return "Empty";
    }
    const dropped = loops.filter((loop) => loop.pipeDroppedAt !== null).length;
    if (dropped > 0) {
      return dropped === 1 ? "1 pipe down" : `${dropped} pipes down`;
    }
    return `${loops.length} looping`;
  }, [loaded, live, loops]);

  const droppedCount = loops.filter((loop) => loop.pipeDroppedAt !== null).length;

  return {
    loops,
    connected: loaded || live,
    now,
    status,
    droppedCount,
    onStop,
    onRounds,
    onInterval,
    onNextFire,
    onPrompt,
  };
}
