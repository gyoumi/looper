"use client";

import { useEffect, useRef, useState } from "react";
import {
  condensePrompt,
  formatAgo,
  formatNextFire,
  formatWaitLeft,
  intervalLabel,
  intervalOptions,
  intervalSelectValue,
  intervalsDiffer,
  isOversizedPrompt,
  isPresetInterval,
  isPresetRound,
  nextFireAtDiffer,
  parseDatetimeLocal,
  parseIntervalSelect,
  parseRoundSelect,
  promptPatchValue,
  roundOptions,
  roundSelectValue,
  roundsDiffer,
  threadHeading,
  toDatetimeLocalValue,
  waitProgress,
} from "@/lib/format";
import type { Loop } from "@/lib/types";
import styles from "./loop-layout.module.css";
import { PromptDialog } from "./PromptDialog";

export function LoopCard({
  loop,
  now,
  onStop,
  onRounds,
  onInterval,
  onNextFire,
  onPrompt,
}: {
  loop: Loop;
  now: number;
  onStop: (conversationId: string) => Promise<void>;
  onRounds: (conversationId: string, maxRounds: number | null) => Promise<void>;
  onInterval: (conversationId: string, minIntervalSeconds: number) => Promise<void>;
  onNextFire: (conversationId: string, nextFireAt: number | null) => Promise<void>;
  onPrompt: (conversationId: string, prompt: string) => Promise<void>;
}) {
  const heading = threadHeading(loop);
  const oversizedPrompt = isOversizedPrompt(loop.prompt);
  const promptPreview = oversizedPrompt
    ? condensePrompt(loop.prompt)
    : loop.prompt;
  const stage =
    loop.title.trim() &&
    loop.label.trim() &&
    loop.label.trim() !== loop.title.trim()
      ? loop.label.trim()
      : "";
  const customCap =
    loop.maxRounds !== null && !isPresetRound(loop.maxRounds);
  const customInterval = !isPresetInterval(loop.minIntervalSeconds);
  const committedSchedule: "interval" | "next" =
    loop.nextFireAt !== null ? "next" : "interval";
  const [customOpen, setCustomOpen] = useState(customCap);
  const [customDraft, setCustomDraft] = useState(
    customCap ? String(loop.maxRounds) : "",
  );
  const [scheduleTab, setScheduleTab] = useState<"interval" | "next">(
    committedSchedule,
  );
  const [schedulePending, setSchedulePending] = useState(false);
  const [intervalCustomOpen, setIntervalCustomOpen] = useState(customInterval);
  const [intervalDraft, setIntervalDraft] = useState(
    customInterval ? String(loop.minIntervalSeconds) : "",
  );
  const [nextDraft, setNextDraft] = useState(
    loop.nextFireAt === null ? "" : toDatetimeLocalValue(loop.nextFireAt),
  );
  const [editingPrompt, setEditingPrompt] = useState(false);
  const [promptDraft, setPromptDraft] = useState(loop.prompt);
  const promptBox = useRef<HTMLTextAreaElement>(null);
  const promptOrigin = useRef(loop.prompt);
  const skipPromptBlur = useRef(false);

  useEffect(() => {
    const nextCustom =
      loop.maxRounds !== null && !isPresetRound(loop.maxRounds);
    setCustomOpen(nextCustom);
    setCustomDraft(nextCustom ? String(loop.maxRounds) : "");
  }, [loop.maxRounds, loop.conversationId]);

  useEffect(() => {
    const committed = loop.nextFireAt !== null ? "next" : "interval";
    setScheduleTab(committed);
    setSchedulePending(false);
    setNextDraft(
      loop.nextFireAt === null ? "" : toDatetimeLocalValue(loop.nextFireAt),
    );
    const nextCustom = !isPresetInterval(loop.minIntervalSeconds);
    setIntervalCustomOpen(nextCustom);
    setIntervalDraft(nextCustom ? String(loop.minIntervalSeconds) : "");
  }, [loop.nextFireAt, loop.minIntervalSeconds, loop.conversationId]);

  useEffect(() => {
    if (!editingPrompt) {
      setPromptDraft(loop.prompt);
    }
  }, [loop.prompt, loop.conversationId, editingPrompt]);

  useEffect(() => {
    if (editingPrompt) {
      const box = promptBox.current;
      box?.focus();
      if (box) {
        const end = box.value.length;
        box.setSelectionRange(end, end);
      }
    }
  }, [editingPrompt]);

  const summary =
    loop.maxRounds === null
      ? `${loop.roundsFired} fired`
      : `${loop.roundsFired} of ${loop.maxRounds}`;
  const ago =
    loop.lastFiredAt === null ? "" : ` · ${formatAgo(loop.lastFiredAt, now)}`;
  const dueAt = loop.nextFireAt ?? loop.waitUntil;
  const next =
    dueAt === null ? "" : ` · next ${formatNextFire(dueAt, now)}`;
  const wait = waitProgress(loop, now);

  function patchRounds(next: number | null): void {
    if (!roundsDiffer(loop.maxRounds, next)) {
      return;
    }
    void onRounds(loop.conversationId, next);
  }

  function patchInterval(seconds: number): void {
    const sameInterval = !intervalsDiffer(loop.minIntervalSeconds, seconds);
    if (sameInterval && loop.nextFireAt === null) {
      return;
    }
    void onInterval(loop.conversationId, seconds);
  }

  function patchNextFire(at: number | null): void {
    if (!nextFireAtDiffer(loop.nextFireAt, at)) {
      return;
    }
    void onNextFire(loop.conversationId, at);
  }

  function restoreCommittedSchedule(): void {
    const committed = loop.nextFireAt !== null ? "next" : "interval";
    setScheduleTab(committed);
    setSchedulePending(false);
    setNextDraft(
      loop.nextFireAt === null ? "" : toDatetimeLocalValue(loop.nextFireAt),
    );
    const nextCustom = !isPresetInterval(loop.minIntervalSeconds);
    setIntervalCustomOpen(nextCustom);
    setIntervalDraft(nextCustom ? String(loop.minIntervalSeconds) : "");
  }

  function selectScheduleTab(nextTab: "interval" | "next"): void {
    const committed = loop.nextFireAt !== null ? "next" : "interval";
    if (nextTab === committed) {
      restoreCommittedSchedule();
      return;
    }
    setScheduleTab(nextTab);
    setSchedulePending(true);
    setIntervalCustomOpen(false);
    setIntervalDraft("");
    setNextDraft("");
  }

  function commitCustom(raw: string): void {
    const parsed = parseRoundSelect(raw.trim());
    if (parsed === "invalid" || parsed === "custom" || parsed === null) {
      setCustomDraft(customCap ? String(loop.maxRounds) : "");
      return;
    }
    if (!roundsDiffer(loop.maxRounds, parsed)) {
      setCustomDraft(String(parsed));
      return;
    }
    patchRounds(parsed);
  }

  function commitInterval(raw: string): void {
    const parsed = parseIntervalSelect(raw.trim());
    if (parsed === "invalid" || parsed === "custom") {
      if (schedulePending) {
        setIntervalDraft("");
        return;
      }
      setIntervalDraft(customInterval ? String(loop.minIntervalSeconds) : "");
      return;
    }
    if (!intervalsDiffer(loop.minIntervalSeconds, parsed) && loop.nextFireAt === null) {
      setIntervalDraft(String(parsed));
      return;
    }
    patchInterval(parsed);
  }

  function commitNextFire(raw: string): void {
    const trimmed = raw.trim();
    if (!trimmed) {
      if (!schedulePending && loop.nextFireAt !== null) {
        setNextDraft(toDatetimeLocalValue(loop.nextFireAt));
      }
      return;
    }
    const parsed = parseDatetimeLocal(trimmed);
    if (parsed === null) {
      setNextDraft(
        schedulePending || loop.nextFireAt === null
          ? ""
          : toDatetimeLocalValue(loop.nextFireAt),
      );
      return;
    }
    if (
      loop.nextFireAt !== null &&
      toDatetimeLocalValue(loop.nextFireAt) === trimmed
    ) {
      return;
    }
    patchNextFire(parsed);
  }

  function beginPromptEdit(): void {
    promptOrigin.current = loop.prompt;
    setPromptDraft(loop.prompt);
    setEditingPrompt(true);
  }

  function cancelPrompt(): void {
    skipPromptBlur.current = true;
    setPromptDraft(loop.prompt);
    setEditingPrompt(false);
  }

  function commitPrompt(): void {
    const next = promptPatchValue(promptOrigin.current, promptDraft);
    setEditingPrompt(false);
    if (next === null) {
      setPromptDraft(loop.prompt);
      return;
    }
    void onPrompt(loop.conversationId, next);
  }

  return (
    <article className={`${styles.card}${loop.pipeDroppedAt ? ` ${styles.cardWarn}` : ""}`}>
      <div className={styles.top}>
        <span className={styles.issue} title={loop.conversationId}>
          {heading}
        </span>
        <button
          type="button"
          className={styles.done}
          onClick={() => void onStop(loop.conversationId)}
        >
          Stop
        </button>
      </div>
      {stage ? <p className={styles.stage}>{stage}</p> : null}
      {editingPrompt && !oversizedPrompt ? (
        <textarea
          ref={promptBox}
          className={styles.promptBox}
          value={promptDraft}
          rows={4}
          onChange={(event) => setPromptDraft(event.target.value)}
          onBlur={() => {
            if (skipPromptBlur.current) {
              skipPromptBlur.current = false;
              return;
            }
            commitPrompt();
          }}
          onKeyDown={(event) => {
            if (event.key === "Escape") {
              event.preventDefault();
              cancelPrompt();
            }
            if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
              event.preventDefault();
              event.currentTarget.blur();
            }
          }}
        />
      ) : (
        <button
          type="button"
          className={styles.prompt}
          aria-haspopup={oversizedPrompt ? "dialog" : undefined}
          onClick={beginPromptEdit}
        >
          <span className={styles.promptText}>{promptPreview}</span>
          {oversizedPrompt ? (
            <span className={styles.promptMore}>Full prompt</span>
          ) : null}
        </button>
      )}
      <PromptDialog
        open={editingPrompt && oversizedPrompt}
        title={heading}
        value={promptDraft}
        onChange={setPromptDraft}
        onSave={commitPrompt}
        onCancel={cancelPrompt}
      />
      <div className={styles.fields}>
        <div className={styles.rounds}>
          <div className={styles.tabs} role="tablist" aria-label="Schedule">
            <button
              type="button"
              role="tab"
              aria-selected={scheduleTab === "interval"}
              className={`${styles.tab} ${scheduleTab === "interval" ? styles.tabOn : ""}`}
              onClick={() => selectScheduleTab("interval")}
            >
              Interval
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={scheduleTab === "next"}
              className={`${styles.tab} ${scheduleTab === "next" ? styles.tabOn : ""}`}
              onClick={() => selectScheduleTab("next")}
            >
              Next fire
            </button>
          </div>
          <span className={styles.roundsControls}>
            {scheduleTab === "interval" ? (
              <>
                <select
                  className={styles.roundsInput}
                  value={
                    intervalCustomOpen
                      ? "custom"
                      : schedulePending
                        ? ""
                        : intervalSelectValue(loop.minIntervalSeconds)
                  }
                  onChange={(event) => {
                    const value = event.target.value;
                    if (value === "") {
                      return;
                    }
                    const parsed = parseIntervalSelect(value);
                    if (parsed === "custom") {
                      setIntervalCustomOpen(true);
                      setIntervalDraft("");
                      return;
                    }
                    if (parsed === "invalid") {
                      return;
                    }
                    setIntervalCustomOpen(false);
                    patchInterval(parsed);
                  }}
                >
                  {schedulePending && !intervalCustomOpen ? (
                    <option value=""></option>
                  ) : null}
                  {intervalOptions().map((choice) => (
                    <option key={choice} value={String(choice)}>
                      {intervalLabel(choice)}
                    </option>
                  ))}
                  <option value="custom">Custom</option>
                </select>
                {intervalCustomOpen ? (
                  <input
                    className={styles.roundsCustom}
                    inputMode="numeric"
                    value={intervalDraft}
                    placeholder="sec"
                    onChange={(event) => setIntervalDraft(event.target.value)}
                    onBlur={() => commitInterval(intervalDraft)}
                    onKeyDown={(event) => {
                      if (event.key === "Enter") {
                        event.currentTarget.blur();
                      }
                    }}
                  />
                ) : null}
              </>
            ) : (
              <input
                className={styles.nextInput}
                type="datetime-local"
                value={nextDraft}
                onChange={(event) => {
                  const value = event.target.value;
                  setNextDraft(value);
                  if (parseDatetimeLocal(value) !== null) {
                    commitNextFire(value);
                  }
                }}
                onBlur={() => {
                  if (parseDatetimeLocal(nextDraft) !== null) {
                    return;
                  }
                  commitNextFire(nextDraft);
                }}
                onKeyDown={(event) => {
                  if (event.key === "Enter") {
                    event.currentTarget.blur();
                  }
                }}
              />
            )}
          </span>
        </div>
        <label className={styles.rounds}>
          <span>Rounds</span>
          <span className={styles.roundsControls}>
            <select
              className={styles.roundsInput}
              value={customOpen ? "custom" : roundSelectValue(loop.maxRounds)}
              onChange={(event) => {
                const parsed = parseRoundSelect(event.target.value);
                if (parsed === "custom") {
                  setCustomOpen(true);
                  setCustomDraft(customCap ? String(loop.maxRounds) : "");
                  return;
                }
                if (parsed === "invalid") {
                  return;
                }
                setCustomOpen(false);
                patchRounds(parsed);
              }}
            >
              {roundOptions().map((choice) => (
                <option
                  key={roundSelectValue(choice)}
                  value={roundSelectValue(choice)}
                >
                  {choice === null ? "Unlimited" : String(choice)}
                </option>
              ))}
              <option value="custom">Custom</option>
            </select>
            {customOpen ? (
              <input
                className={styles.roundsCustom}
                inputMode="numeric"
                value={customDraft}
                placeholder="e.g. 8"
                onChange={(event) => setCustomDraft(event.target.value)}
                onBlur={() => commitCustom(customDraft)}
                onKeyDown={(event) => {
                  if (event.key === "Enter") {
                    event.currentTarget.blur();
                  }
                }}
              />
            ) : null}
          </span>
        </label>
      </div>
      {wait ? (
        <div
          className={styles.wait}
          role="progressbar"
          aria-label="Time until next round"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={wait.percent}
        >
          <span className={styles.waitTrack}>
            <span
              className={styles.waitFill}
              style={{ width: `${wait.percent}%` }}
            />
          </span>
          <span className={styles.waitLabel}>
            {wait.leftMs <= 0
              ? "due now"
              : `waiting · ${formatWaitLeft(wait.leftMs)}`}
          </span>
        </div>
      ) : null}
      {loop.pipeDroppedAt ? (
        <p className={styles.pipeAlert} role="alert">
          Pipe dropped {formatAgo(loop.pipeDroppedAt, now)}. Cursor is not
          holding this wait.
        </p>
      ) : null}
      <p className={styles.meta}>
        {summary}
        {ago}
        {next}
      </p>
    </article>
  );
}
