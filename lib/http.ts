import type { IncomingMessage, ServerResponse } from "node:http";
import { LoopStoreError, store } from "./store";
import type { LoopPatch, LoopPut, StopInput, StopStatus } from "./types";

const STOP_STATUSES = new Set<StopStatus>(["completed", "aborted", "error"]);

function sendJson(res: ServerResponse, status: number, body: unknown): void {
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
  });
  res.end(payload);
}

async function readJson(req: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  const raw = Buffer.concat(chunks).toString("utf8").trim();
  if (!raw) {
    return {};
  }
  return JSON.parse(raw) as unknown;
}

function asObject(input: unknown): Record<string, unknown> | string {
  if (input === null || typeof input !== "object" || Array.isArray(input)) {
    return "Body must be a JSON object.";
  }
  return input as Record<string, unknown>;
}

function parseNextFireInput(
  value: unknown,
  present: boolean,
): number | null | undefined | string {
  if (!present) {
    return undefined;
  }
  if (value === null) {
    return null;
  }
  if (typeof value === "number") {
    if (!Number.isFinite(value)) {
      return "nextFireAt must be unix milliseconds or an ISO timestamp.";
    }
    return value;
  }
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (!trimmed) {
      return "nextFireAt must be unix milliseconds or an ISO timestamp.";
    }
    if (/^-?\d+$/.test(trimmed)) {
      return Number(trimmed);
    }
    const ms = Date.parse(trimmed);
    if (Number.isNaN(ms)) {
      return "nextFireAt must be unix milliseconds or an ISO timestamp.";
    }
    return ms;
  }
  return "nextFireAt must be unix milliseconds or an ISO timestamp.";
}

function parsePut(conversationId: string, input: unknown): LoopPut | string {
  const body = asObject(input);
  if (typeof body === "string") {
    return body;
  }
  if (typeof body.prompt !== "string") {
    return "prompt must be a string.";
  }
  if (body.label !== undefined && typeof body.label !== "string") {
    return "label must be a string.";
  }
  if (body.title !== undefined && typeof body.title !== "string") {
    return "title must be a string.";
  }
  const put: LoopPut = { conversationId, prompt: body.prompt };
  if (typeof body.label === "string") {
    put.label = body.label;
  }
  if (typeof body.title === "string") {
    put.title = body.title;
  }
  if (body.minIntervalSeconds !== undefined) {
    if (typeof body.minIntervalSeconds !== "number") {
      return "minIntervalSeconds must be a number.";
    }
    put.minIntervalSeconds = body.minIntervalSeconds;
  }
  if (body.maxRounds !== undefined) {
    if (body.maxRounds !== null && typeof body.maxRounds !== "number") {
      return "maxRounds must be a positive integer or null.";
    }
    put.maxRounds = body.maxRounds;
  }
  if (typeof body.workspaceRoot === "string") {
    put.workspaceRoot = body.workspaceRoot;
  }
  const nextFireAt = parseNextFireInput(body.nextFireAt, body.nextFireAt !== undefined);
  if (typeof nextFireAt === "string") {
    return nextFireAt;
  }
  if (nextFireAt !== undefined) {
    put.nextFireAt = nextFireAt;
  }
  return put;
}

function parsePatch(input: unknown): LoopPatch | string {
  const body = asObject(input);
  if (typeof body === "string") {
    return body;
  }
  const patch: LoopPatch = {};
  if (body.prompt !== undefined) {
    if (typeof body.prompt !== "string") {
      return "prompt must be a string.";
    }
    patch.prompt = body.prompt;
  }
  if (body.label !== undefined) {
    if (typeof body.label !== "string") {
      return "label must be a string.";
    }
    patch.label = body.label;
  }
  if (body.title !== undefined) {
    if (typeof body.title !== "string") {
      return "title must be a string.";
    }
    patch.title = body.title;
  }
  if (body.minIntervalSeconds !== undefined) {
    if (typeof body.minIntervalSeconds !== "number") {
      return "minIntervalSeconds must be a number.";
    }
    patch.minIntervalSeconds = body.minIntervalSeconds;
  }
  if (body.maxRounds !== undefined) {
    if (body.maxRounds !== null && typeof body.maxRounds !== "number") {
      return "maxRounds must be a positive integer or null.";
    }
    patch.maxRounds = body.maxRounds;
  }
  if (typeof body.workspaceRoot === "string") {
    patch.workspaceRoot = body.workspaceRoot;
  }
  const nextFireAt = parseNextFireInput(body.nextFireAt, body.nextFireAt !== undefined);
  if (typeof nextFireAt === "string") {
    return nextFireAt;
  }
  if (nextFireAt !== undefined) {
    patch.nextFireAt = nextFireAt;
  }
  return patch;
}

function parseStop(input: unknown): StopInput | string {
  const body = asObject(input);
  if (typeof body === "string") {
    return body;
  }
  const conversationId =
    typeof body.conversationId === "string"
      ? body.conversationId
      : typeof body.conversation_id === "string"
        ? body.conversation_id
        : "";
  if (!conversationId.trim()) {
    return "conversationId must be a non-empty string.";
  }
  const rawStatus = body.status;
  const status: StopStatus =
    typeof rawStatus === "string" && STOP_STATUSES.has(rawStatus as StopStatus)
      ? (rawStatus as StopStatus)
      : "completed";
  const stop: StopInput = { conversationId, status };
  const workspaceRoot =
    typeof body.workspaceRoot === "string"
      ? body.workspaceRoot
      : Array.isArray(body.workspace_roots) &&
          typeof body.workspace_roots[0] === "string"
        ? body.workspace_roots[0]
        : undefined;
  if (workspaceRoot !== undefined) {
    stop.workspaceRoot = workspaceRoot;
  }
  return stop;
}

function loopPath(pathname: string): string | null {
  const match = pathname.match(/^\/api\/loops\/([^/]+)$/);
  if (!match) {
    return null;
  }
  return decodeURIComponent(match[1]);
}

function firePath(pathname: string): string | null {
  const match = pathname.match(/^\/api\/loops\/([^/]+)\/fire$/);
  if (!match) {
    return null;
  }
  return decodeURIComponent(match[1]);
}

function claimPath(pathname: string): string | null {
  const match = pathname.match(/^\/api\/loops\/([^/]+)\/claim$/);
  if (!match) {
    return null;
  }
  return decodeURIComponent(match[1]);
}

function pipePath(pathname: string): string | null {
  const match = pathname.match(/^\/api\/loops\/([^/]+)\/pipe$/);
  if (!match) {
    return null;
  }
  return decodeURIComponent(match[1]);
}

function parsePipe(input: unknown): { holding: boolean } | string {
  const body = asObject(input);
  if (typeof body === "string") {
    return body;
  }
  if (typeof body.holding !== "boolean") {
    return "holding must be a boolean.";
  }
  return { holding: body.holding };
}

export async function handleApi(
  req: IncomingMessage,
  res: ServerResponse,
  pathname: string,
): Promise<boolean> {
  if (req.method === "GET" && pathname === "/api/loops") {
    sendJson(res, 200, { loops: store.list() });
    return true;
  }

  if (req.method === "POST" && pathname === "/api/hooks/stop") {
    let parsed: unknown;
    try {
      parsed = await readJson(req);
    } catch {
      sendJson(res, 400, { error: "Invalid JSON." });
      return true;
    }
    const stop = parseStop(parsed);
    if (typeof stop === "string") {
      sendJson(res, 400, { error: stop });
      return true;
    }
    sendJson(res, 200, store.stop(stop));
    return true;
  }

  const fireId = firePath(pathname);
  if (req.method === "POST" && fireId) {
    const fired = store.fire(fireId);
    if (!fired) {
      sendJson(res, 409, { error: "Loop is not due." });
      return true;
    }
    sendJson(res, 200, fired);
    return true;
  }

  const claimId = claimPath(pathname);
  if (req.method === "POST" && claimId) {
    const claimed = store.claim(claimId);
    if (!claimed) {
      sendJson(res, 404, { error: "Loop is not active." });
      return true;
    }
    sendJson(res, 200, claimed);
    return true;
  }

  const pipeId = pipePath(pathname);
  if (req.method === "POST" && pipeId) {
    let parsed: unknown;
    try {
      parsed = await readJson(req);
    } catch {
      sendJson(res, 400, { error: "Invalid JSON." });
      return true;
    }
    const pipe = parsePipe(parsed);
    if (typeof pipe === "string") {
      sendJson(res, 400, { error: pipe });
      return true;
    }
    const loop = store.setPipeHolding(pipeId, pipe.holding);
    if (!loop) {
      sendJson(res, 404, { error: "Loop is not active." });
      return true;
    }
    sendJson(res, 200, { loop });
    return true;
  }

  const id = loopPath(pathname);
  if (!id) {
    return false;
  }

  if (req.method === "GET") {
    const loop = store.get(id);
    if (!loop) {
      sendJson(res, 404, { error: "Loop is not active." });
      return true;
    }
    sendJson(res, 200, { loop });
    return true;
  }

  if (req.method === "DELETE") {
    if (!store.remove(id)) {
      sendJson(res, 404, { error: "Loop is not active." });
      return true;
    }
    res.writeHead(204);
    res.end();
    return true;
  }

  if (req.method === "PUT" || req.method === "PATCH") {
    let parsed: unknown;
    try {
      parsed = await readJson(req);
    } catch {
      sendJson(res, 400, { error: "Invalid JSON." });
      return true;
    }
    try {
      if (req.method === "PUT") {
        const put = parsePut(id, parsed);
        if (typeof put === "string") {
          sendJson(res, 400, { error: put });
          return true;
        }
        sendJson(res, 200, { loop: store.put(put) });
        return true;
      }
      const patch = parsePatch(parsed);
      if (typeof patch === "string") {
        sendJson(res, 400, { error: patch });
        return true;
      }
      const loop = store.patch(id, patch);
      if (!loop) {
        sendJson(res, 404, { error: "Loop is not active." });
        return true;
      }
      sendJson(res, 200, { loop });
      return true;
    } catch (error) {
      if (error instanceof LoopStoreError) {
        sendJson(res, 400, { error: error.message });
        return true;
      }
      throw error;
    }
  }

  return false;
}
