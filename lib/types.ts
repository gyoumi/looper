export type Loop = {
  conversationId: string;
  prompt: string;
  title: string;
  label: string;
  minIntervalSeconds: number;
  nextFireAt: number | null;
  maxRounds: number | null;
  roundsFired: number;
  lastFiredAt: number | null;
  waitUntil: number | null;
  waitStartedAt: number | null;
  pipeDroppedAt: number | null;
  workspaceRoot: string;
  createdAt: number;
  updatedAt: number;
};

export type LoopPut = {
  conversationId: string;
  prompt: string;
  title?: string;
  label?: string;
  minIntervalSeconds?: number;
  nextFireAt?: number | null;
  maxRounds?: number | null;
  workspaceRoot?: string;
};

export type LoopPatch = {
  prompt?: string;
  title?: string;
  label?: string;
  minIntervalSeconds?: number;
  nextFireAt?: number | null;
  maxRounds?: number | null;
  workspaceRoot?: string;
};

export type StopInput = {
  conversationId: string;
  status: StopStatus;
  workspaceRoot?: string;
};

export type StopStatus = "completed" | "aborted" | "error";

export type StopDecision =
  | { action: "idle" }
  | { action: "continue"; prompt: string; waitMs: number };

export type LoopMessage =
  | { type: "snapshot"; loops: Loop[] }
  | { type: "error"; message: string };
