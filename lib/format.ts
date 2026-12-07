export function formatAgo(from: number, now: number): string {
  const seconds = Math.max(0, Math.floor((now - from) / 1000));
  if (seconds < 10) {
    return "just now";
  }
  if (seconds < 60) {
    return `${seconds}s ago`;
  }
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) {
    return `${minutes}m ago`;
  }
  const hours = Math.floor(minutes / 60);
  return `${hours}h ago`;
}

export function shortId(conversationId: string): string {
  return conversationId.slice(0, 8);
}

export const ROUND_CHOICES: ReadonlyArray<number | null> = [
  null,
  1,
  2,
  3,
  5,
  10,
  20,
  50,
  100,
];

export function isPresetRound(maxRounds: number | null): boolean {
  return ROUND_CHOICES.includes(maxRounds);
}

export function roundSelectValue(maxRounds: number | null): string {
  if (maxRounds === null) {
    return "unlimited";
  }
  if (isPresetRound(maxRounds)) {
    return String(maxRounds);
  }
  return "custom";
}

export function parseRoundSelect(value: string): number | null | "invalid" | "custom" {
  if (value === "unlimited") {
    return null;
  }
  if (value === "custom") {
    return "custom";
  }
  if (!/^\d+$/.test(value)) {
    return "invalid";
  }
  const rounds = Number(value);
  if (!Number.isInteger(rounds) || rounds < 1) {
    return "invalid";
  }
  return rounds;
}

export function promptPatchValue(current: string, draft: string): string | null {
  const next = draft.trim();
  if (!next || next === current.trim()) {
    return null;
  }
  return next;
}

export const PROMPT_PREVIEW_CHARS = 160;
export const PROMPT_INLINE_MAX_CHARS = 480;
export const PROMPT_INLINE_MAX_LINES = 4;

export function isOversizedPrompt(prompt: string): boolean {
  const text = prompt.trim();
  if (text.length > PROMPT_INLINE_MAX_CHARS) {
    return true;
  }
  let lines = 1;
  for (let i = 0; i < text.length; i += 1) {
    if (text.charCodeAt(i) === 10) {
      lines += 1;
      if (lines > PROMPT_INLINE_MAX_LINES) {
        return true;
      }
    }
  }
  return false;
}

function truncateAtWord(text: string, max: number): string {
  const collapsed = text.replace(/\s+/g, " ").trim();
  if (collapsed.length <= max) {
    return collapsed;
  }
  const slice = collapsed.slice(0, max);
  const space = slice.lastIndexOf(" ");
  const cut = space >= Math.floor(max * 0.55) ? slice.slice(0, space) : slice;
  return cut.replace(/[.,;:]+$/, "").trimEnd();
}

export function condensePrompt(prompt: string): string {
  const text = prompt.trim();
  if (!isOversizedPrompt(text)) {
    return text;
  }
  const firstBlock = (text.split(/\n\s*\n/)[0] ?? text).trim();
  const firstLine =
    firstBlock.split("\n").find((line) => line.trim())?.trim() ?? text;
  const source =
    firstLine.length <= PROMPT_PREVIEW_CHARS ? firstLine : firstBlock;
  return `${truncateAtWord(source, PROMPT_PREVIEW_CHARS).replace(/[.,;:]+$/, "")}…`;
}

export function roundsDiffer(
  current: number | null,
  next: number | null,
): boolean {
  return current !== next;
}

export function roundOptions(): Array<number | null> {
  return [...ROUND_CHOICES];
}

export const MAX_INTERVAL_SECONDS = 48 * 3600;

export const INTERVAL_CHOICES: ReadonlyArray<number> = [
  0, 15, 30, 60, 120, 300, 600, 1800, 3600, 7200, 10800, 21600, 43200, 86400,
  172800,
];

export function isPresetInterval(seconds: number): boolean {
  return INTERVAL_CHOICES.includes(seconds);
}

export function intervalSelectValue(seconds: number): string {
  if (isPresetInterval(seconds)) {
    return String(seconds);
  }
  return "custom";
}

export function parseIntervalSelect(
  value: string,
): number | "invalid" | "custom" {
  if (value === "custom") {
    return "custom";
  }
  if (!/^\d+$/.test(value)) {
    return "invalid";
  }
  const seconds = Number(value);
  if (
    !Number.isInteger(seconds) ||
    seconds < 0 ||
    seconds > MAX_INTERVAL_SECONDS
  ) {
    return "invalid";
  }
  return seconds;
}

export function intervalLabel(seconds: number): string {
  if (seconds === 0) {
    return "Immediate";
  }
  if (seconds % 3600 === 0) {
    return `${seconds / 3600}h`;
  }
  if (seconds % 60 === 0) {
    return `${seconds / 60}m`;
  }
  return `${seconds}s`;
}

export function intervalOptions(): number[] {
  return [...INTERVAL_CHOICES];
}

export function intervalsDiffer(current: number, next: number): boolean {
  return current !== next;
}

export const HOOK_TIMEOUT_SECONDS = 14 * 24 * 3600;

export const MAX_NEXT_FIRE_MS = HOOK_TIMEOUT_SECONDS * 1000;

export function toDatetimeLocalValue(ms: number): string {
  const date = new Date(ms);
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function parseDatetimeLocal(value: string): number | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(value.trim());
  if (!match) {
    return null;
  }
  const date = new Date(
    Number(match[1]),
    Number(match[2]) - 1,
    Number(match[3]),
    Number(match[4]),
    Number(match[5]),
    0,
    0,
  );
  if (Number.isNaN(date.getTime())) {
    return null;
  }
  return date.getTime();
}

export function formatNextFire(at: number, now: number): string {
  const delta = at - now;
  if (delta <= 0) {
    return "due now";
  }
  if (delta < 60_000) {
    return "in under a minute";
  }
  if (delta < 3_600_000) {
    return `in ${Math.floor(delta / 60_000)}m`;
  }
  if (delta < 24 * 3_600_000) {
    return `in ${Math.floor(delta / 3_600_000)}h`;
  }
  const date = new Date(at);
  const weekdays = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${weekdays[date.getDay()]} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function formatWaitLeft(ms: number): string {
  if (ms <= 0) {
    return "due now";
  }
  const total = Math.ceil(ms / 1000);
  const days = Math.floor(total / 86400);
  const hours = Math.floor((total % 86400) / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = total % 60;
  if (days > 0) {
    return hours > 0 ? `${days}d ${hours}h` : `${days}d`;
  }
  if (hours > 0) {
    return minutes > 0 ? `${hours}h ${minutes}m` : `${hours}h`;
  }
  if (minutes > 0) {
    return `${minutes}m ${seconds}s`;
  }
  return `${seconds}s`;
}

export type WaitProgress = {
  dueAt: number;
  startedAt: number;
  totalMs: number;
  leftMs: number;
  percent: number;
};

export function waitProgress(
  loop: {
    nextFireAt: number | null;
    waitUntil: number | null;
    waitStartedAt?: number | null;
    minIntervalSeconds: number;
    lastFiredAt: number | null;
    createdAt: number;
  },
  now: number,
): WaitProgress | null {
  const waitStartedAt = loop.waitStartedAt ?? null;
  let dueAt: number | null = null;
  let startedAt: number | null = null;
  if (loop.nextFireAt !== null) {
    if (waitStartedAt === null) {
      return null;
    }
    dueAt = loop.nextFireAt;
    startedAt = waitStartedAt;
  } else if (loop.waitUntil !== null && loop.minIntervalSeconds > 0) {
    dueAt = loop.waitUntil;
    startedAt = waitStartedAt ?? dueAt - loop.minIntervalSeconds * 1000;
  } else {
    return null;
  }
  const totalMs = Math.max(1, dueAt - startedAt);
  const leftMs = Math.max(0, dueAt - now);
  return {
    dueAt,
    startedAt,
    totalMs,
    leftMs,
    percent: Math.min(100, Math.round((leftMs / totalMs) * 100)),
  };
}

export function nextFireAtDiffer(
  current: number | null,
  next: number | null,
): boolean {
  return current !== next;
}

export function threadHeading(loop: {
  title: string;
  label: string;
  conversationId: string;
}): string {
  if (loop.title.trim()) {
    return loop.title.trim();
  }
  if (loop.label.trim()) {
    return loop.label.trim();
  }
  return shortId(loop.conversationId);
}
