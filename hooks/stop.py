#!/usr/bin/env python3
import json
import os
import signal
import sys
import time
import urllib.error
import urllib.parse
import urllib.request

LOOPER = "http://127.0.0.1:3848"
POLL_MS = 15_000
HOOK_HOLD_MS = 14 * 24 * 60 * 60 * 1000
WAIT_DIR = "/tmp/looper-wait"
LOOPS_PATH = os.environ.get("LOOPER_STATE_PATH") or os.path.join(
    os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "data", "loops.json"
)

alive = True


def has_persisted_loop(conversation_id: str) -> bool:
    try:
        with open(LOOPS_PATH, "r", encoding="utf-8") as handle:
            parsed = json.load(handle)
    except (OSError, json.JSONDecodeError):
        return False
    rows = parsed.get("loops") if isinstance(parsed, dict) else None
    if not isinstance(rows, list):
        return False
    return any(
        isinstance(row, dict) and row.get("conversationId") == conversation_id
        for row in rows
    )


def on_signal(_signum: int, _frame: object) -> None:
    global alive
    alive = False


def post(path: str, body: dict) -> dict:
    request = urllib.request.Request(
        LOOPER + path,
        data=json.dumps(body).encode("utf-8"),
        headers={"Content-Type": "application/json"},
        method="POST",
    )
    with urllib.request.urlopen(request, timeout=8) as response:
        raw = response.read().decode("utf-8")
        if not raw:
            return {}
        return json.loads(raw)


def post_retry(
    path: str,
    body: dict,
    *,
    conversation_id: str,
    holding: bool,
    pipe: str | None,
) -> dict | None:
    while True:
        if cursor_gone(pipe):
            return None
        try:
            return post(path, body)
        except urllib.error.HTTPError:
            raise
        except (urllib.error.URLError, TimeoutError, json.JSONDecodeError):
            if not holding and not has_persisted_loop(conversation_id):
                return None
            time.sleep(POLL_MS / 1000)


def pid_path(conversation_id: str) -> str:
    return os.path.join(
        WAIT_DIR, urllib.parse.quote(conversation_id, safe="") + ".pid"
    )


def write_pid(conversation_id: str) -> None:
    os.makedirs(WAIT_DIR, exist_ok=True)
    with open(pid_path(conversation_id), "w", encoding="utf-8") as handle:
        handle.write(str(os.getpid()))


def clear_pid(conversation_id: str) -> None:
    try:
        os.remove(pid_path(conversation_id))
    except FileNotFoundError:
        return


def stdout_pipe() -> str | None:
    try:
        link = os.readlink("/proc/self/fd/1")
    except OSError:
        return None
    if link.startswith("pipe:"):
        return link
    return None


def pipe_has_other_end(link: str) -> bool:
    me = str(os.getpid())
    try:
        pids = os.listdir("/proc")
    except OSError:
        return True
    for pid in pids:
        if pid == me or not pid.isdigit():
            continue
        fd_dir = f"/proc/{pid}/fd"
        try:
            names = os.listdir(fd_dir)
        except OSError:
            continue
        for name in names:
            try:
                if os.readlink(f"{fd_dir}/{name}") == link:
                    return True
            except OSError:
                continue
    return False


def cursor_gone(pipe: str | None) -> bool:
    if not alive:
        return True
    if os.getppid() == 1:
        return True
    if pipe is not None and not pipe_has_other_end(pipe):
        return True
    return False


def idle() -> None:
    print("{}")


def main() -> None:
    signal.signal(signal.SIGTERM, on_signal)
    signal.signal(signal.SIGINT, on_signal)
    signal.signal(signal.SIGHUP, on_signal)

    raw = sys.stdin.read()
    try:
        payload = json.loads(raw) if raw.strip() else {}
    except json.JSONDecodeError:
        idle()
        return

    conversation_id = (
        payload.get("conversation_id") or payload.get("session_id") or ""
    )
    if not conversation_id:
        idle()
        return

    status = payload.get("status") or "completed"
    roots = payload.get("workspace_roots") or []
    workspace_root = roots[0] if roots else ""
    holding = False
    pipe = stdout_pipe()

    try:
        while True:
            if cursor_gone(pipe):
                idle()
                return
            try:
                decision = post_retry(
                    "/api/hooks/stop",
                    {
                        "conversationId": conversation_id,
                        "status": status,
                        "workspaceRoot": workspace_root,
                    },
                    conversation_id=conversation_id,
                    holding=holding,
                    pipe=pipe,
                )
            except urllib.error.HTTPError:
                idle()
                return

            if not decision or decision.get("action") != "continue":
                idle()
                return

            wait_ms = int(decision.get("waitMs") or 0)
            if wait_ms <= 0:
                break
            if wait_ms > HOOK_HOLD_MS:
                idle()
                return
            if not holding:
                write_pid(conversation_id)
                holding = True
            time.sleep(min(wait_ms, POLL_MS) / 1000)

        encoded = urllib.parse.quote(conversation_id, safe="")
        while True:
            if cursor_gone(pipe):
                idle()
                return
            try:
                claimed = post_retry(
                    f"/api/loops/{encoded}/claim",
                    {},
                    conversation_id=conversation_id,
                    holding=holding,
                    pipe=pipe,
                )
                break
            except urllib.error.HTTPError as error:
                if error.code == 404:
                    idle()
                    return
                time.sleep(POLL_MS / 1000)

        if not claimed:
            idle()
            return
        prompt = claimed.get("prompt")
        if not prompt:
            idle()
            return

        print(json.dumps({"followup_message": prompt}))
    finally:
        if holding:
            clear_pid(conversation_id)


if __name__ == "__main__":
    main()
