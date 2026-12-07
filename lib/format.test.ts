import assert from "node:assert/strict";
import { test } from "node:test";
import {
  formatNextFire,
  formatWaitLeft,
  intervalLabel,
  intervalSelectValue,
  parseDatetimeLocal,
  parseIntervalSelect,
  parseRoundSelect,
  condensePrompt,
  isOversizedPrompt,
  promptPatchValue,
  roundOptions,
  roundSelectValue,
  roundsDiffer,
  threadHeading,
  toDatetimeLocalValue,
  waitProgress,
} from "./format";

test("unlimited select value is unlimited", () => {
  assert.equal(parseRoundSelect("unlimited"), null);
  assert.equal(roundSelectValue(null), "unlimited");
});

test("a listed cap parses", () => {
  assert.equal(parseRoundSelect("10"), 10);
  assert.equal(roundSelectValue(10), "10");
});

test("a number not in the list is custom", () => {
  assert.equal(roundSelectValue(8), "custom");
  assert.equal(parseRoundSelect("custom"), "custom");
});

test("zero and junk are invalid", () => {
  assert.equal(parseRoundSelect("0"), "invalid");
  assert.equal(parseRoundSelect("nope"), "invalid");
});

test("round options always start with unlimited", () => {
  assert.equal(roundOptions()[0], null);
  assert.equal(roundOptions().includes(8), false);
});

test("prompt patch is skipped when the draft was not edited", () => {
  assert.equal(promptPatchValue("keep going", "keep going"), null);
  assert.equal(promptPatchValue("keep going", "  keep going  "), null);
  assert.equal(promptPatchValue("keep going", "   "), null);
  assert.equal(promptPatchValue("keep going", ""), null);
});

test("prompt patch returns the trimmed text when it changed", () => {
  assert.equal(
    promptPatchValue("keep going", "  run the next cycle  "),
    "run the next cycle",
  );
});

test("short prompts stay full on the card", () => {
  const prompt =
    "Run another loop iteration. Poll review comments and CI, then report.";
  assert.equal(isOversizedPrompt(prompt), false);
  assert.equal(condensePrompt(prompt), prompt);
});

test("a long multiline prompt is condensed to the first line", () => {
  const prompt = [
    "You are the scheduled maintenance agent for this repository.",
    "",
    "## Schedule context",
    "This fire is one iteration. After you finish, PATCH nextFireAt.",
    "Skip Saturday and Sunday unless the prompt says otherwise.",
    "Keep going for many more lines of instructions that would overflow a card.",
    "API notes, environment hints, and extra constraints follow here.",
  ].join("\n");
  assert.equal(isOversizedPrompt(prompt), true);
  assert.equal(
    condensePrompt(prompt),
    "You are the scheduled maintenance agent for this repository…",
  );
});

test("a long single-line prompt truncates at a word boundary", () => {
  const prompt =
    "Continue the loop. " +
    "Poll review comments, CI, workers, and failing tests. ".repeat(12);
  assert.equal(isOversizedPrompt(prompt), true);
  const preview = condensePrompt(prompt);
  assert.equal(preview.endsWith("…"), true);
  assert.match(preview, /^Continue the loop/);
  assert.ok(preview.length <= 161);
  assert.ok(preview.length < prompt.length);
});

test("rounds patch is skipped when the cap did not change", () => {
  assert.equal(roundsDiffer(null, null), false);
  assert.equal(roundsDiffer(8, 8), false);
  assert.equal(roundsDiffer(null, 8), true);
  assert.equal(roundsDiffer(8, null), true);
  assert.equal(roundsDiffer(8, 10), true);
});

test("immediate interval is zero seconds", () => {
  assert.equal(parseIntervalSelect("0"), 0);
  assert.equal(intervalSelectValue(0), "0");
  assert.equal(intervalLabel(0), "Immediate");
});

test("listed intervals parse and label in seconds, minutes, or hours", () => {
  assert.equal(parseIntervalSelect("30"), 30);
  assert.equal(intervalLabel(30), "30s");
  assert.equal(intervalLabel(120), "2m");
  assert.equal(intervalLabel(3600), "1h");
  assert.equal(intervalLabel(7200), "2h");
  assert.equal(intervalLabel(10800), "3h");
  assert.equal(intervalLabel(21600), "6h");
  assert.equal(intervalLabel(43200), "12h");
  assert.equal(intervalLabel(86400), "24h");
  assert.equal(intervalLabel(172800), "48h");
  assert.equal(intervalSelectValue(120), "120");
  assert.equal(intervalSelectValue(172800), "172800");
});

test("a number not in the interval list is custom", () => {
  assert.equal(intervalSelectValue(90), "custom");
  assert.equal(parseIntervalSelect("custom"), "custom");
  assert.equal(parseIntervalSelect("90"), 90);
  assert.equal(parseIntervalSelect("7200"), 7200);
});

test("interval above 48 hours or junk is invalid", () => {
  assert.equal(parseIntervalSelect("172801"), "invalid");
  assert.equal(parseIntervalSelect("nope"), "invalid");
});

test("datetime-local round trips in the local timezone", () => {
  const local = new Date(2026, 8, 17, 11, 0, 0, 0).getTime();
  assert.equal(parseDatetimeLocal(toDatetimeLocalValue(local)), local);
  assert.equal(parseDatetimeLocal("not-a-date"), null);
});

test("next fire labels due, short waits, and weekday times", () => {
  const now = new Date(2026, 8, 16, 10, 0, 0, 0).getTime();
  assert.equal(formatNextFire(now - 1_000, now), "due now");
  assert.equal(formatNextFire(now + 30_000, now), "in under a minute");
  assert.equal(formatNextFire(now + 5 * 60_000, now), "in 5m");
  assert.equal(formatNextFire(now + 3 * 3_600_000, now), "in 3h");
  assert.equal(
    formatNextFire(new Date(2026, 8, 18, 11, 0, 0, 0).getTime(), now),
    "Fri 11:00",
  );
});

test("wait left labels seconds, minutes, hours, and days", () => {
  assert.equal(formatWaitLeft(0), "due now");
  assert.equal(formatWaitLeft(-1), "due now");
  assert.equal(formatWaitLeft(1_000), "1s");
  assert.equal(formatWaitLeft(5 * 60_000 + 12_000), "5m 12s");
  assert.equal(formatWaitLeft(3 * 3_600_000), "3h");
  assert.equal(formatWaitLeft(3 * 3_600_000 + 60_000), "3h 1m");
  assert.equal(formatWaitLeft(2 * 86_400_000 + 3_600_000), "2d 1h");
});

test("wait progress is hidden until the interval cooldown starts", () => {
  const loop = {
    nextFireAt: null,
    waitUntil: null,
    minIntervalSeconds: 600,
    lastFiredAt: 1_000_000,
    createdAt: 1_000_000,
  };
  assert.equal(waitProgress(loop, 1_000_000), null);
});

test("wait progress drains across an interval cooldown", () => {
  const loop = {
    nextFireAt: null,
    waitUntil: 1_000_000 + 600_000,
    minIntervalSeconds: 600,
    lastFiredAt: 1_000_000,
    createdAt: 1_000_000,
  };
  assert.equal(waitProgress(loop, 1_000_000)?.percent, 100);
  assert.equal(waitProgress(loop, 1_000_000)?.leftMs, 600_000);
  assert.equal(waitProgress(loop, 1_000_000 + 300_000)?.percent, 50);
  assert.equal(waitProgress(loop, 1_000_000 + 600_000)?.percent, 0);
  assert.equal(waitProgress(loop, 1_000_000 + 600_000)?.leftMs, 0);
});

test("wait progress for nextFireAt is hidden until the wait starts", () => {
  const loop = {
    nextFireAt: 1_000_000 + 3_600_000,
    waitUntil: null,
    minIntervalSeconds: 120,
    lastFiredAt: 1_000_000,
    createdAt: 1_000_000,
  };
  assert.equal(waitProgress(loop, 1_000_000 + 1_800_000), null);
});

test("wait progress for nextFireAt drains from waitStartedAt", () => {
  const loop = {
    nextFireAt: 2_000_000 + 600_000,
    waitUntil: null,
    waitStartedAt: 2_000_000,
    minIntervalSeconds: 120,
    lastFiredAt: 1_000_000,
    createdAt: 1_000_000,
  };
  assert.equal(waitProgress(loop, 2_000_000)?.percent, 100);
  assert.equal(waitProgress(loop, 2_000_000 + 300_000)?.percent, 50);
  assert.equal(waitProgress(loop, 2_000_000 + 300_000)?.leftMs, 300_000);
});

test("thread heading prefers title, then label, then the short id", () => {
  assert.equal(
    threadHeading({
      title: "Issue #17 triage",
      label: "triage",
      conversationId: "aaaaaaaa-1111",
    }),
    "Issue #17 triage",
  );
  assert.equal(
    threadHeading({
      title: "",
      label: "ci loop",
      conversationId: "bbbbbbbb-aaaa",
    }),
    "ci loop",
  );
  assert.equal(
    threadHeading({
      title: "  ",
      label: "",
      conversationId: "cccccccc-ffff",
    }),
    "cccccccc",
  );
});
