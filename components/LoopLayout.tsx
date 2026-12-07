"use client";

import { useEffect, useRef } from "react";
import { useLoops } from "@/hooks/use-loops";
import { threadHeading } from "@/lib/format";
import { LoopCard } from "./LoopCard";
import styles from "./loop-layout.module.css";

export function LoopLayout({ skin }: { skin: string }) {
  const {
    loops,
    now,
    status,
    droppedCount,
    onStop,
    onRounds,
    onInterval,
    onNextFire,
    onPrompt,
  } = useLoops();
  const seenDrops = useRef(new Set<string>());

  useEffect(() => {
    const dropped = loops.filter((loop) => loop.pipeDroppedAt !== null);
    document.title = dropped.length
      ? `${dropped.length} pipe down · Looper`
      : "Looper";
    for (const loop of dropped) {
      if (seenDrops.current.has(loop.conversationId)) {
        continue;
      }
      seenDrops.current.add(loop.conversationId);
      const body = threadHeading(loop);
      if (typeof Notification === "undefined") {
        continue;
      }
      if (Notification.permission === "default") {
        void Notification.requestPermission().then((permission) => {
          if (permission === "granted") {
            new Notification("Looper pipe dropped", { body });
          }
        });
        continue;
      }
      if (Notification.permission === "granted") {
        new Notification("Looper pipe dropped", { body });
      }
    }
    for (const id of [...seenDrops.current]) {
      if (!dropped.some((loop) => loop.conversationId === id)) {
        seenDrops.current.delete(id);
      }
    }
  }, [loops]);

  return (
    <div className={`${styles.page} ${skin}`}>
      <header className={styles.header}>
        <h1 className={styles.heading}>Looper</h1>
        <p className={`${styles.status}${droppedCount ? ` ${styles.statusWarn}` : ""}`}>
          {status}
        </p>
      </header>
      {loops.length === 0 ? (
        <p className={styles.empty}>No loops.</p>
      ) : (
        <div className={styles.grid}>
          {loops.map((loop) => (
            <LoopCard
              key={loop.conversationId}
              loop={loop}
              now={now}
              onStop={onStop}
              onRounds={onRounds}
              onInterval={onInterval}
              onNextFire={onNextFire}
              onPrompt={onPrompt}
            />
          ))}
        </div>
      )}
    </div>
  );
}
