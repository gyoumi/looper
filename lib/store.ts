import { EventEmitter } from "node:events";
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { MAX_INTERVAL_SECONDS, MAX_NEXT_FIRE_MS } from "./format";
import type {
  Loop,
  LoopPatch,
  LoopPut,
  StopDecision,
  StopInput,
} from "./types";

export class LoopStoreError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "LoopStoreError";
  }
}

function trimId(value: string): string {
  const conversationId = value.trim();
  if (!conversationId) {
    throw new LoopStoreError("conversationId must be a non-empty string.");
  }
  return conversationId;
}

function trimPrompt(value: string): string {
  const prompt = value.trim();
  if (!prompt) {
    throw new LoopStoreError("prompt must be a non-empty string.");
  }
  return prompt;
}

function parseMaxRounds(value: unknown, present: boolean): number | null | undefined {
  if (!present) {
    return undefined;
  }
  if (value === null) {
    return null;
  }
  if (typeof value !== "number" || !Number.isInteger(value) || value < 1) {
    throw new LoopStoreError("maxRounds must be a positive integer or null.");
  }
  return value;
}

function parseInterval(value: unknown, present: boolean): number | undefined {
  if (!present) {
    return undefined;
  }
  if (
    typeof value !== "number" ||
    !Number.isInteger(value) ||
    value < 0 ||
    value > MAX_INTERVAL_SECONDS
  ) {
    throw new LoopStoreError(
      "minIntervalSeconds must be an integer from 0 to 172800.",
    );
  }
  return value;
}

function parseNextFireAt(
  value: unknown,
  present: boolean,
  now: number,
): number | null | undefined {
  if (!present) {
    return undefined;
  }
  if (value === null) {
    return null;
  }
  if (typeof value !== "number" || !Number.isFinite(value)) {
    throw new LoopStoreError("nextFireAt must be unix milliseconds or null.");
  }
  if (value - now > MAX_NEXT_FIRE_MS) {
    throw new LoopStoreError("nextFireAt must be within 14 days.");
  }
  return value;
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function asLoop(raw: unknown): Loop | null {
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) {
    return null;
  }
  const row = raw as Record<string, unknown>;
  if (typeof row.conversationId !== "string" || !row.conversationId.trim()) {
    return null;
  }
  if (typeof row.prompt !== "string" || !row.prompt.trim()) {
    return null;
  }
  const minIntervalSeconds = isFiniteNumber(row.minIntervalSeconds)
    ? Math.max(0, Math.min(MAX_INTERVAL_SECONDS, Math.trunc(row.minIntervalSeconds)))
    : 0;
  const nextFireAt = row.nextFireAt === null || isFiniteNumber(row.nextFireAt)
    ? (row.nextFireAt as number | null)
    : null;
  const maxRounds =
    row.maxRounds === null
      ? null
      : isFiniteNumber(row.maxRounds) && row.maxRounds >= 1
        ? Math.trunc(row.maxRounds)
        : null;
  const roundsFired =
    isFiniteNumber(row.roundsFired) && row.roundsFired >= 0
      ? Math.trunc(row.roundsFired)
      : 0;
  const lastFiredAt =
    row.lastFiredAt === null || isFiniteNumber(row.lastFiredAt)
      ? (row.lastFiredAt as number | null)
      : null;
  const waitUntil =
    row.waitUntil === null || isFiniteNumber(row.waitUntil)
      ? (row.waitUntil as number | null)
      : null;
  const waitStartedAt =
    row.waitStartedAt === null || isFiniteNumber(row.waitStartedAt)
      ? (row.waitStartedAt as number | null)
      : null;
  const pipeDroppedAt =
    row.pipeDroppedAt === null || isFiniteNumber(row.pipeDroppedAt)
      ? (row.pipeDroppedAt as number | null)
      : null;
  const createdAt = isFiniteNumber(row.createdAt) ? row.createdAt : 0;
  const updatedAt = isFiniteNumber(row.updatedAt) ? row.updatedAt : createdAt;
  return {
    conversationId: row.conversationId.trim(),
    prompt: row.prompt.trim(),
    title: typeof row.title === "string" ? row.title.trim() : "",
    label: typeof row.label === "string" ? row.label.trim() : "",
    minIntervalSeconds,
    nextFireAt,
    maxRounds,
    roundsFired,
    lastFiredAt,
    waitUntil,
    waitStartedAt,
    pipeDroppedAt,
    workspaceRoot: typeof row.workspaceRoot === "string" ? row.workspaceRoot.trim() : "",
    createdAt,
    updatedAt,
  };
}

export function loopIsDue(loop: Loop, now: number): boolean {
  if (loop.waitStartedAt === null) {
    return false;
  }
  if (loop.nextFireAt !== null) {
    return loop.nextFireAt <= now;
  }
  return loop.waitUntil !== null && loop.waitUntil <= now;
}

export class LoopStore extends EventEmitter {
  private readonly loops = new Map<string, Loop>();

  constructor(
    private readonly clock: () => number = Date.now,
    private readonly persistPath?: string,
  ) {
    super();
    this.loadFromDisk();
  }

  private loadFromDisk(): void {
    if (!this.persistPath) {
      return;
    }
    try {
      const parsed = JSON.parse(readFileSync(this.persistPath, "utf8")) as {
        loops?: unknown;
      };
      const rows = Array.isArray(parsed.loops) ? parsed.loops : [];
      for (const row of rows) {
        const loop = asLoop(row);
        if (loop) {
          this.loops.set(loop.conversationId, loop);
        }
      }
    } catch {
      return;
    }
  }

  private persist(): void {
    if (!this.persistPath) {
      return;
    }
    mkdirSync(dirname(this.persistPath), { recursive: true });
    const tmp = `${this.persistPath}.${process.pid}.tmp`;
    writeFileSync(tmp, `${JSON.stringify({ loops: this.list() })}\n`);
    renameSync(tmp, this.persistPath);
  }

  private commit(conversationId: string, loop: Loop): void {
    this.loops.set(conversationId, loop);
    this.persist();
    this.emit("change");
  }

  list(): Loop[] {
    return [...this.loops.values()].sort((left, right) =>
      left.conversationId.localeCompare(right.conversationId),
    );
  }

  get(conversationId: string): Loop | undefined {
    return this.loops.get(conversationId);
  }

  put(body: LoopPut): Loop {
    const conversationId = trimId(body.conversationId);
    const now = this.clock();
    const current = this.loops.get(conversationId);
    if (current) {
      const next: Loop = {
        ...current,
        prompt: trimPrompt(body.prompt),
        updatedAt: now,
      };
      if (body.title !== undefined) {
        next.title = body.title.trim();
      }
      if (body.label !== undefined) {
        next.label = body.label.trim();
      }
      if (body.workspaceRoot !== undefined) {
        next.workspaceRoot = body.workspaceRoot.trim();
      }
      this.commit(conversationId, next);
      return next;
    }
    const loop: Loop = {
      conversationId,
      prompt: trimPrompt(body.prompt),
      title: body.title?.trim() ?? "",
      label: body.label?.trim() ?? "",
      minIntervalSeconds:
        parseInterval(body.minIntervalSeconds, body.minIntervalSeconds !== undefined) ??
        0,
      nextFireAt:
        parseNextFireAt(body.nextFireAt, body.nextFireAt !== undefined, now) ?? null,
      maxRounds: parseMaxRounds(body.maxRounds, body.maxRounds !== undefined) ?? null,
      roundsFired: 0,
      lastFiredAt: null,
      waitUntil: null,
      waitStartedAt: null,
      pipeDroppedAt: null,
      workspaceRoot: body.workspaceRoot?.trim() ?? "",
      createdAt: now,
      updatedAt: now,
    };
    this.commit(conversationId, loop);
    return loop;
  }

  patch(conversationId: string, body: LoopPatch): Loop | null {
    const current = this.loops.get(conversationId);
    if (!current) {
      return null;
    }
    const next: Loop = { ...current, updatedAt: this.clock() };
    if (body.prompt !== undefined) {
      next.prompt = trimPrompt(body.prompt);
    }
    if (body.title !== undefined) {
      next.title = body.title.trim();
    }
    if (body.label !== undefined) {
      next.label = body.label.trim();
    }
    if (body.minIntervalSeconds !== undefined) {
      next.minIntervalSeconds =
        parseInterval(body.minIntervalSeconds, true) ?? current.minIntervalSeconds;
    }
    if (body.nextFireAt !== undefined) {
      const nextFireAt = parseNextFireAt(body.nextFireAt, true, this.clock());
      next.nextFireAt = nextFireAt === undefined ? current.nextFireAt : nextFireAt;
    }
    if (body.maxRounds !== undefined) {
      const maxRounds = parseMaxRounds(body.maxRounds, true);
      next.maxRounds = maxRounds === undefined ? current.maxRounds : maxRounds;
    }
    if (body.workspaceRoot !== undefined) {
      next.workspaceRoot = body.workspaceRoot.trim();
    }
    if (next.nextFireAt !== null) {
      next.waitUntil = null;
    } else if (
      (body.minIntervalSeconds !== undefined || body.nextFireAt !== undefined) &&
      (current.waitStartedAt !== null || current.waitUntil !== null)
    ) {
      const started =
        current.waitStartedAt ??
        (current.waitUntil !== null
          ? current.waitUntil - current.minIntervalSeconds * 1000
          : this.clock());
      next.waitStartedAt = started;
      next.waitUntil = started + next.minIntervalSeconds * 1000;
    }
    this.commit(conversationId, next);
    return next;
  }

  remove(conversationId: string): boolean {
    const gone = this.loops.delete(conversationId);
    if (gone) {
      this.persist();
      this.emit("change");
    }
    return gone;
  }

  stop(input: StopInput): StopDecision {
    if (input.status === "aborted" || input.status === "error") {
      this.remove(input.conversationId);
      return { action: "idle" };
    }
    const loop = this.loops.get(input.conversationId);
    if (!loop) {
      return { action: "idle" };
    }
    if (loop.maxRounds !== null && loop.roundsFired >= loop.maxRounds) {
      this.remove(input.conversationId);
      return { action: "idle" };
    }
    const now = this.clock();
    const workspaceRoot = input.workspaceRoot?.trim() || loop.workspaceRoot;
    if (loop.nextFireAt !== null) {
      if (
        loop.waitStartedAt === null ||
        workspaceRoot !== loop.workspaceRoot ||
        loop.pipeDroppedAt !== null
      ) {
        this.commit(input.conversationId, {
          ...loop,
          waitStartedAt: loop.waitStartedAt ?? now,
          pipeDroppedAt: null,
          workspaceRoot,
          updatedAt: now,
        });
      }
      return {
        action: "continue",
        prompt: loop.prompt,
        waitMs: Math.max(0, loop.nextFireAt - now),
      };
    }
    let waitUntil = loop.waitUntil;
    if (
      waitUntil === null ||
      workspaceRoot !== loop.workspaceRoot ||
      loop.pipeDroppedAt !== null
    ) {
      waitUntil = waitUntil ?? now + loop.minIntervalSeconds * 1000;
      this.commit(input.conversationId, {
        ...loop,
        waitUntil,
        waitStartedAt: loop.waitStartedAt ?? now,
        pipeDroppedAt: null,
        workspaceRoot,
        updatedAt: now,
      });
    }
    return {
      action: "continue",
      prompt: loop.prompt,
      waitMs: Math.max(0, waitUntil - now),
    };
  }

  setPipeHolding(conversationId: string, holding: boolean): Loop | null {
    const loop = this.loops.get(conversationId);
    if (!loop) {
      return null;
    }
    if (holding) {
      if (loop.pipeDroppedAt === null) {
        return loop;
      }
      const next: Loop = {
        ...loop,
        pipeDroppedAt: null,
        updatedAt: this.clock(),
      };
      this.commit(conversationId, next);
      return next;
    }
    if (loop.waitStartedAt === null || loop.pipeDroppedAt !== null) {
      return loop;
    }
    const now = this.clock();
    const next: Loop = {
      ...loop,
      pipeDroppedAt: now,
      updatedAt: now,
    };
    this.commit(conversationId, next);
    return next;
  }

  fire(conversationId: string): Loop | null {
    const loop = this.loops.get(conversationId);
    if (!loop || !loopIsDue(loop, this.clock())) {
      return null;
    }
    return this.claim(conversationId);
  }

  claim(conversationId: string): Loop | null {
    const loop = this.loops.get(conversationId);
    if (!loop) {
      return null;
    }
    if (loop.maxRounds !== null && loop.roundsFired >= loop.maxRounds) {
      this.remove(conversationId);
      return null;
    }
    const now = this.clock();
    const next: Loop = {
      ...loop,
      nextFireAt: null,
      waitUntil: null,
      waitStartedAt: null,
      pipeDroppedAt: null,
      roundsFired: loop.roundsFired + 1,
      lastFiredAt: now,
      updatedAt: now,
    };
    this.commit(conversationId, next);
    return next;
  }
}

export const store = new LoopStore(
  Date.now,
  process.env.LOOPER_STATE_PATH ?? "data/loops.json",
);
