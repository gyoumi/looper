import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { LoopStore, loopIsDue } from "./store";

function store(now = 1_000_000): LoopStore {
  return new LoopStore(() => now);
}

test("put creates a loop with unlimited rounds", () => {
  const loop = store().put({
    conversationId: "conv-1",
    prompt: "continue the loop",
  });
  assert.equal(loop.maxRounds, null);
  assert.equal(loop.roundsFired, 0);
  assert.equal(loop.minIntervalSeconds, 0);
  assert.equal(loop.nextFireAt, null);
  assert.equal(loop.title, "");
  assert.equal(loop.label, "");
  assert.equal(loop.prompt, "continue the loop");
  assert.equal(loop.lastFiredAt, null);
  assert.equal(loop.pipeDroppedAt, null);
});

test("put rejects a blank conversation id", () => {
  assert.throws(
    () => store().put({ conversationId: "  ", prompt: "go" }),
    /conversationId/,
  );
});

test("put rejects a blank prompt", () => {
  assert.throws(
    () => store().put({ conversationId: "conv-1", prompt: " " }),
    /prompt/,
  );
});

test("put on an existing loop updates prompt but keeps counters and schedule", () => {
  const s = store();
  s.put({
    conversationId: "conv-1",
    prompt: "first",
    minIntervalSeconds: 600,
    maxRounds: 9,
  });
  s.claim("conv-1");
  const next = s.put({
    conversationId: "conv-1",
    prompt: "second",
    title: "PR #42 CI checks",
    label: "ci",
    minIntervalSeconds: 120,
    nextFireAt: null,
    maxRounds: null,
  });
  assert.equal(next.prompt, "second");
  assert.equal(next.title, "PR #42 CI checks");
  assert.equal(next.label, "ci");
  assert.equal(next.roundsFired, 1);
  assert.equal(next.lastFiredAt, 1_000_000);
  assert.equal(next.minIntervalSeconds, 600);
  assert.equal(next.maxRounds, 9);
});

test("put on an existing loop keeps nextFireAt even if the body clears it", () => {
  const s = store();
  s.put({
    conversationId: "conv-1",
    prompt: "first",
    nextFireAt: 1_000_000 + 3_600_000,
  });
  const next = s.put({
    conversationId: "conv-1",
    prompt: "second",
    nextFireAt: null,
    minIntervalSeconds: 120,
  });
  assert.equal(next.nextFireAt, 1_000_000 + 3_600_000);
  assert.equal(next.minIntervalSeconds, 0);
});

test("put create stamps waitUntil and waitStartedAt as null", () => {
  const loop = store().put({ conversationId: "conv-1", prompt: "go" });
  assert.equal(loop.waitUntil, null);
  assert.equal(loop.waitStartedAt, null);
});

test("patch can set the follow-up prompt", () => {
  const s = store();
  s.put({ conversationId: "conv-1", prompt: "go" });
  assert.equal(
    s.patch("conv-1", { prompt: "run the next loop iteration" })?.prompt,
    "run the next loop iteration",
  );
});

test("patch can set the thread title", () => {
  const s = store();
  s.put({ conversationId: "conv-1", prompt: "go" });
  assert.equal(
    s.patch("conv-1", { title: "Fix pagination tests" })?.title,
    "Fix pagination tests",
  );
});

test("patch can set a round cap and clear it back to unlimited", () => {
  const s = store();
  s.put({ conversationId: "conv-1", prompt: "go" });
  assert.equal(s.patch("conv-1", { maxRounds: 4 })!.maxRounds, 4);
  assert.equal(s.patch("conv-1", { maxRounds: null })!.maxRounds, null);
});

test("patch can set the min interval including immediate", () => {
  const s = store();
  s.put({ conversationId: "conv-1", prompt: "go" });
  assert.equal(
    s.patch("conv-1", { minIntervalSeconds: 120 })?.minIntervalSeconds,
    120,
  );
  assert.equal(
    s.patch("conv-1", { minIntervalSeconds: 0 })?.minIntervalSeconds,
    0,
  );
  assert.equal(
    s.patch("conv-1", { minIntervalSeconds: 172800 })?.minIntervalSeconds,
    172800,
  );
});

test("patch rejects an interval above 48 hours", () => {
  const s = store();
  s.put({ conversationId: "conv-1", prompt: "go" });
  assert.throws(
    () => s.patch("conv-1", { minIntervalSeconds: 172801 }),
    /minIntervalSeconds/,
  );
});

test("patch rejects a zero round cap", () => {
  const s = store();
  s.put({ conversationId: "conv-1", prompt: "go" });
  assert.throws(() => s.patch("conv-1", { maxRounds: 0 }), /maxRounds/);
});

test("patch of a missing loop returns null", () => {
  assert.equal(store().patch("missing", { label: "x" }), null);
});

test("stop on abort removes the loop", () => {
  const s = store();
  s.put({ conversationId: "conv-1", prompt: "go" });
  const decision = s.stop({ conversationId: "conv-1", status: "aborted" });
  assert.equal(decision.action, "idle");
  assert.equal(s.get("conv-1"), undefined);
});

test("stop on error removes the loop", () => {
  const s = store();
  s.put({ conversationId: "conv-1", prompt: "go" });
  assert.equal(s.stop({ conversationId: "conv-1", status: "error" }).action, "idle");
  assert.equal(s.get("conv-1"), undefined);
});

test("stop on completed returns the stored prompt", () => {
  const s = store();
  s.put({ conversationId: "conv-1", prompt: "next round" });
  const decision = s.stop({ conversationId: "conv-1", status: "completed" });
  assert.deepEqual(decision, {
    action: "continue",
    prompt: "next round",
    waitMs: 0,
  });
});

test("stop of an unknown chat is idle", () => {
  assert.equal(
    store().stop({ conversationId: "nope", status: "completed" }).action,
    "idle",
  );
});

test("stop waits the full interval after a round, even if the round ran long", () => {
  let now = 1_000_000;
  const s = new LoopStore(() => now);
  s.put({
    conversationId: "conv-1",
    prompt: "go",
    minIntervalSeconds: 60,
  });
  s.claim("conv-1");
  now = 1_000_000 + 180_000;
  const decision = s.stop({ conversationId: "conv-1", status: "completed" });
  assert.equal(decision.action, "continue");
  if (decision.action === "continue") {
    assert.equal(decision.waitMs, 60_000);
  }
  now = 1_000_000 + 190_000;
  const again = s.stop({ conversationId: "conv-1", status: "completed" });
  if (again.action === "continue") {
    assert.equal(again.waitMs, 50_000);
  }
});

test("stop waits the interval on the first fire", () => {
  const s = store();
  s.put({
    conversationId: "conv-1",
    prompt: "go",
    minIntervalSeconds: 120,
  });
  const decision = s.stop({ conversationId: "conv-1", status: "completed" });
  assert.equal(decision.action, "continue");
  if (decision.action === "continue") {
    assert.equal(decision.waitMs, 120_000);
  }
  assert.equal(s.get("conv-1")?.waitUntil, 1_000_000 + 120_000);
  assert.equal(s.get("conv-1")?.waitStartedAt, 1_000_000);
});

test("nextFireAt beats the min interval, including on the first fire", () => {
  let now = 1_000_000;
  const s = new LoopStore(() => now);
  s.put({
    conversationId: "conv-1",
    prompt: "weekday 11am",
    minIntervalSeconds: 0,
    nextFireAt: 1_000_000 + 86_400_000,
  });
  const first = s.stop({ conversationId: "conv-1", status: "completed" });
  assert.equal(first.action, "continue");
  if (first.action === "continue") {
    assert.equal(first.waitMs, 86_400_000);
  }
  assert.equal(s.get("conv-1")?.waitStartedAt, 1_000_000);
  assert.equal(s.get("conv-1")?.waitUntil, null);
  now = 1_000_000 + 86_400_000;
  const due = s.stop({ conversationId: "conv-1", status: "completed" });
  if (due.action === "continue") {
    assert.equal(due.waitMs, 0);
  }
});

test("claim clears nextFireAt and waitUntil so the next wait uses the interval", () => {
  const s = store(2_000_000);
  s.put({
    conversationId: "conv-1",
    prompt: "go",
    minIntervalSeconds: 30,
    nextFireAt: 2_000_000 + 60_000,
  });
  const claimed = s.claim("conv-1");
  assert.equal(claimed?.nextFireAt, null);
  assert.equal(claimed?.waitUntil, null);
  assert.equal(claimed?.waitStartedAt, null);
  const decision = s.stop({ conversationId: "conv-1", status: "completed" });
  if (decision.action === "continue") {
    assert.equal(decision.waitMs, 30_000);
  }
});

test("patch interval keeps elapsed time since the wait began", () => {
  let now = 1_000_000;
  const s = new LoopStore(() => now);
  s.put({
    conversationId: "conv-1",
    prompt: "go",
    minIntervalSeconds: 300,
  });
  s.stop({ conversationId: "conv-1", status: "completed" });
  now = 1_000_000 + 180_000;
  const patched = s.patch("conv-1", { minIntervalSeconds: 1800 });
  assert.equal(patched?.waitStartedAt, 1_000_000);
  assert.equal(patched?.waitUntil, 1_000_000 + 1_800_000);
  const decision = s.stop({ conversationId: "conv-1", status: "completed" });
  if (decision.action === "continue") {
    assert.equal(decision.waitMs, 1_620_000);
  }
});

test("patch interval to shorter than elapsed time is due immediately", () => {
  let now = 1_000_000;
  const s = new LoopStore(() => now);
  s.put({
    conversationId: "conv-1",
    prompt: "go",
    minIntervalSeconds: 600,
  });
  s.stop({ conversationId: "conv-1", status: "completed" });
  now = 1_000_000 + 480_000;
  const patched = s.patch("conv-1", { minIntervalSeconds: 300 });
  assert.equal(patched?.waitStartedAt, 1_000_000);
  assert.equal(patched?.waitUntil, 1_000_000 + 300_000);
  const decision = s.stop({ conversationId: "conv-1", status: "completed" });
  if (decision.action === "continue") {
    assert.equal(decision.waitMs, 0);
  }
});

test("patch interval while not waiting does not start a cooldown", () => {
  const s = store();
  s.put({
    conversationId: "conv-1",
    prompt: "go",
    minIntervalSeconds: 120,
  });
  const patched = s.patch("conv-1", { minIntervalSeconds: 600 });
  assert.equal(patched?.waitUntil, null);
  assert.equal(patched?.waitStartedAt, null);
});

test("switching from nextFireAt to an interval keeps elapsed time", () => {
  let now = 1_000_000;
  const s = new LoopStore(() => now);
  s.put({
    conversationId: "conv-1",
    prompt: "go",
    minIntervalSeconds: 300,
    nextFireAt: 1_000_000 + 86_400_000,
  });
  s.stop({ conversationId: "conv-1", status: "completed" });
  now = 1_000_000 + 180_000;
  const patched = s.patch("conv-1", {
    minIntervalSeconds: 1800,
    nextFireAt: null,
  });
  assert.equal(patched?.nextFireAt, null);
  assert.equal(patched?.waitStartedAt, 1_000_000);
  assert.equal(patched?.waitUntil, 1_000_000 + 1_800_000);
});

test("patch nextFireAt clears waitUntil", () => {
  const s = store();
  s.put({
    conversationId: "conv-1",
    prompt: "go",
    minIntervalSeconds: 120,
  });
  s.stop({ conversationId: "conv-1", status: "completed" });
  const patched = s.patch("conv-1", { nextFireAt: 1_000_000 + 3_600_000 });
  assert.equal(patched?.waitUntil, null);
  assert.equal(patched?.waitStartedAt, 1_000_000);
  assert.equal(patched?.nextFireAt, 1_000_000 + 3_600_000);
});

test("patch can set and clear nextFireAt", () => {
  const s = store();
  s.put({ conversationId: "conv-1", prompt: "go" });
  assert.equal(
    s.patch("conv-1", { nextFireAt: 1_000_000 + 3_600_000 })?.nextFireAt,
    1_000_000 + 3_600_000,
  );
  assert.equal(s.patch("conv-1", { nextFireAt: null })?.nextFireAt, null);
});

test("patch rejects a nextFireAt more than 14 days out", () => {
  const s = store();
  s.put({ conversationId: "conv-1", prompt: "go" });
  assert.throws(
    () => s.patch("conv-1", { nextFireAt: 1_000_000 + 15 * 24 * 3600 * 1000 }),
    /14 days/,
  );
});

test("claim increments roundsFired and stamps lastFiredAt", () => {
  const s = store(2_000_000);
  s.put({ conversationId: "conv-1", prompt: "go" });
  const claimed = s.claim("conv-1");
  assert.ok(claimed);
  assert.equal(claimed.roundsFired, 1);
  assert.equal(claimed.lastFiredAt, 2_000_000);
});

test("stop after the round cap is reached removes the loop", () => {
  const s = store();
  s.put({ conversationId: "conv-1", prompt: "go", maxRounds: 1 });
  s.claim("conv-1");
  const decision = s.stop({ conversationId: "conv-1", status: "completed" });
  assert.equal(decision.action, "idle");
  assert.equal(s.get("conv-1"), undefined);
});

test("unlimited rounds never cap", () => {
  const s = store();
  s.put({ conversationId: "conv-1", prompt: "go" });
  for (let i = 0; i < 20; i += 1) {
    s.claim("conv-1");
  }
  const decision = s.stop({ conversationId: "conv-1", status: "completed" });
  assert.equal(decision.action, "continue");
  assert.equal(s.get("conv-1")?.roundsFired, 20);
});

test("list returns every loop", () => {
  const s = store();
  s.put({ conversationId: "b", prompt: "two" });
  s.put({ conversationId: "a", prompt: "one" });
  assert.deepEqual(
    s.list().map((loop) => loop.conversationId),
    ["a", "b"],
  );
});

test("remove deletes a loop", () => {
  const s = store();
  s.put({ conversationId: "conv-1", prompt: "go" });
  assert.equal(s.remove("conv-1"), true);
  assert.equal(s.remove("conv-1"), false);
});

test("stop stores the workspace root for the waker", () => {
  const s = store();
  s.put({ conversationId: "conv-1", prompt: "go" });
  s.stop({
    conversationId: "conv-1",
    status: "completed",
    workspaceRoot: "/workspace/example-app",
  });
  assert.equal(
    s.get("conv-1")?.workspaceRoot,
    "/workspace/example-app",
  );
});

test("loopIsDue is false until the stop hook arms a wait", () => {
  const s = store();
  s.put({
    conversationId: "conv-1",
    prompt: "go",
    minIntervalSeconds: 60,
  });
  const loop = s.get("conv-1");
  assert.ok(loop);
  assert.equal(loopIsDue(loop, 1_000_000), false);
});

test("loopIsDue is true after an interval wait elapses", () => {
  let now = 1_000_000;
  const s = new LoopStore(() => now);
  s.put({
    conversationId: "conv-1",
    prompt: "go",
    minIntervalSeconds: 60,
  });
  s.stop({ conversationId: "conv-1", status: "completed" });
  now = 1_000_000 + 59_000;
  assert.equal(loopIsDue(s.get("conv-1")!, now), false);
  now = 1_000_000 + 60_000;
  assert.equal(loopIsDue(s.get("conv-1")!, now), true);
});

test("fire claims a due loop and ignores one that is still waiting", () => {
  let now = 1_000_000;
  const s = new LoopStore(() => now);
  s.put({
    conversationId: "conv-1",
    prompt: "go",
    minIntervalSeconds: 60,
  });
  s.stop({ conversationId: "conv-1", status: "completed" });
  assert.equal(s.fire("conv-1"), null);
  now = 1_000_000 + 60_000;
  const fired = s.fire("conv-1");
  assert.equal(fired?.roundsFired, 1);
  assert.equal(fired?.waitUntil, null);
  assert.equal(s.fire("conv-1"), null);
});

test("fire claims a due nextFireAt after the stop hook arms it", () => {
  let now = 1_000_000;
  const s = new LoopStore(() => now);
  s.put({
    conversationId: "conv-1",
    prompt: "weekday 9am",
    nextFireAt: 1_000_000 + 3_600_000,
  });
  s.stop({ conversationId: "conv-1", status: "completed" });
  now = 1_000_000 + 3_599_000;
  assert.equal(s.fire("conv-1"), null);
  now = 1_000_000 + 3_600_000;
  assert.equal(s.fire("conv-1")?.roundsFired, 1);
});

test("persists rounds, wait, interval, and workspace across a new store", () => {
  const dir = mkdtempSync(join(tmpdir(), "looper-"));
  const path = join(dir, "loops.json");
  try {
    let now = 1_000_000;
    const first = new LoopStore(() => now, path);
    first.put({
      conversationId: "conv-1",
      prompt: "go",
      minIntervalSeconds: 1800,
      title: "Refactor auth middleware",
      workspaceRoot: "/workspace/example-app",
    });
    first.claim("conv-1");
    now = 1_100_000;
    first.stop({ conversationId: "conv-1", status: "completed" });
    const second = new LoopStore(() => 1_200_000, path);
    const loop = second.get("conv-1");
    assert.equal(loop?.roundsFired, 1);
    assert.equal(loop?.minIntervalSeconds, 1800);
    assert.equal(loop?.title, "Refactor auth middleware");
    assert.equal(loop?.workspaceRoot, "/workspace/example-app");
    assert.equal(loop?.waitStartedAt, 1_100_000);
    assert.equal(loop?.waitUntil, 1_100_000 + 1_800_000);
    assert.equal(loop?.lastFiredAt, 1_000_000);
    assert.equal(loop?.pipeDroppedAt, null);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a missing persist file starts empty", () => {
  const dir = mkdtempSync(join(tmpdir(), "looper-"));
  const path = join(dir, "loops.json");
  try {
    const s = new LoopStore(() => 1_000_000, path);
    assert.deepEqual(s.list(), []);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("junk on disk is ignored", () => {
  const dir = mkdtempSync(join(tmpdir(), "looper-"));
  const path = join(dir, "loops.json");
  try {
    writeFileSync(path, "not json");
    const s = new LoopStore(() => 1_000_000, path);
    assert.deepEqual(s.list(), []);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("remove persists the empty list", () => {
  const dir = mkdtempSync(join(tmpdir(), "looper-"));
  const path = join(dir, "loops.json");
  try {
    const first = new LoopStore(() => 1_000_000, path);
    first.put({ conversationId: "conv-1", prompt: "go" });
    first.remove("conv-1");
    const saved = JSON.parse(readFileSync(path, "utf8")) as { loops: unknown[] };
    assert.deepEqual(saved.loops, []);
    const second = new LoopStore(() => 2_000_000, path);
    assert.equal(second.get("conv-1"), undefined);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("setPipeHolding stamps a drop only while a wait is armed", () => {
  let now = 1_000_000;
  const s = new LoopStore(() => now);
  s.put({ conversationId: "conv-1", prompt: "go", minIntervalSeconds: 60 });
  assert.equal(s.setPipeHolding("conv-1", false)?.pipeDroppedAt, null);
  s.stop({ conversationId: "conv-1", status: "completed" });
  now = 1_010_000;
  const dropped = s.setPipeHolding("conv-1", false);
  assert.equal(dropped?.pipeDroppedAt, 1_010_000);
  assert.equal(s.setPipeHolding("conv-1", false)?.pipeDroppedAt, 1_010_000);
  now = 1_020_000;
  assert.equal(s.setPipeHolding("conv-1", true)?.pipeDroppedAt, null);
});

test("stop clears a dropped pipe when the hook is holding again", () => {
  let now = 1_000_000;
  const s = new LoopStore(() => now);
  s.put({
    conversationId: "conv-1",
    prompt: "go",
    nextFireAt: 1_000_000 + 3_600_000,
  });
  s.stop({ conversationId: "conv-1", status: "completed" });
  now = 1_100_000;
  s.setPipeHolding("conv-1", false);
  assert.equal(s.get("conv-1")?.pipeDroppedAt, 1_100_000);
  now = 1_200_000;
  s.stop({ conversationId: "conv-1", status: "completed" });
  assert.equal(s.get("conv-1")?.pipeDroppedAt, null);
  assert.equal(s.get("conv-1")?.waitStartedAt, 1_000_000);
});

test("claim clears a dropped pipe", () => {
  let now = 1_000_000;
  const s = new LoopStore(() => now);
  s.put({
    conversationId: "conv-1",
    prompt: "go",
    minIntervalSeconds: 60,
  });
  s.stop({ conversationId: "conv-1", status: "completed" });
  now = 1_060_000;
  s.setPipeHolding("conv-1", false);
  const claimed = s.claim("conv-1");
  assert.equal(claimed?.pipeDroppedAt, null);
  assert.equal(claimed?.waitStartedAt, null);
});

test("persists a dropped pipe across a new store", () => {
  const dir = mkdtempSync(join(tmpdir(), "looper-"));
  const path = join(dir, "loops.json");
  try {
    let now = 1_000_000;
    const first = new LoopStore(() => now, path);
    first.put({
      conversationId: "conv-1",
      prompt: "go",
      minIntervalSeconds: 60,
    });
    first.stop({ conversationId: "conv-1", status: "completed" });
    now = 1_050_000;
    first.setPipeHolding("conv-1", false);
    const second = new LoopStore(() => 1_060_000, path);
    assert.equal(second.get("conv-1")?.pipeDroppedAt, 1_050_000);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
