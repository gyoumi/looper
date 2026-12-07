#!/usr/bin/env python3
import fcntl
import json
import os
import subprocess
import sys
import time
import urllib.error
import urllib.parse
import urllib.request

LOOPER = "http://127.0.0.1:3848"
POLL_S = 15
GRACE_MS = 45_000
HEARTBEAT_S = 15 * 60
WAIT_DIR = "/tmp/looper-wait"
LOCK_PATH = "/tmp/looper-wake.lock"
PIPE_LOG = "/tmp/looper-pipe.log"
AGENT = os.path.expanduser("~/.local/bin/cursor-agent")

_last_heartbeat: dict[str, float] = {}


def log(message: str) -> None:
    stamp = time.strftime("%Y-%m-%dT%H:%M:%S%z")
    line = f"{stamp} {message}"
    print(line, file=sys.stderr, flush=True)
    try:
        with open(PIPE_LOG, "a", encoding="utf-8") as handle:
            handle.write(line + "\n")
    except OSError:
        return


def get_json(path: str) -> dict:
    with urllib.request.urlopen(LOOPER + path, timeout=8) as response:
        raw = response.read().decode("utf-8")
        return json.loads(raw) if raw else {}


def post_json(path: str, body: dict | None = None) -> tuple[int, dict]:
    request = urllib.request.Request(
        LOOPER + path,
        data=json.dumps(body or {}).encode("utf-8"),
        headers={"Content-Type": "application/json"},
        method="POST",
    )
    try:
        with urllib.request.urlopen(request, timeout=8) as response:
            raw = response.read().decode("utf-8")
            parsed = json.loads(raw) if raw else {}
            return response.status, parsed
    except urllib.error.HTTPError as error:
        raw = error.read().decode("utf-8")
        try:
            parsed = json.loads(raw) if raw else {}
        except json.JSONDecodeError:
            parsed = {}
        return error.code, parsed


def waiter_pid(conversation_id: str) -> int | None:
    path = os.path.join(
        WAIT_DIR, urllib.parse.quote(conversation_id, safe="") + ".pid"
    )
    try:
        pid = int(open(path, encoding="utf-8").read().strip())
    except (FileNotFoundError, ValueError, OSError):
        return None
    try:
        command = open(f"/proc/{pid}/cmdline", "rb").read().decode("utf-8", "replace")
    except OSError:
        return None
    if "stop.py" not in command:
        return None
    return pid


def waiter_ppid(pid: int) -> int | None:
    try:
        return int(open(f"/proc/{pid}/stat", encoding="utf-8").read().split()[3])
    except (OSError, IndexError, ValueError):
        return None


def waiter_alive(conversation_id: str) -> bool:
    pid = waiter_pid(conversation_id)
    if pid is None:
        return False
    ppid = waiter_ppid(pid)
    return ppid is not None and ppid != 1


def due(loop: dict, now_ms: int) -> bool:
    if loop.get("waitStartedAt") is None:
        return False
    next_fire = loop.get("nextFireAt")
    if next_fire is not None:
        return next_fire + 2000 <= now_ms
    wait_until = loop.get("waitUntil")
    return wait_until is not None and wait_until + 2000 <= now_ms


def heading(loop: dict) -> str:
    title = (loop.get("title") or "").strip()
    if title:
        return title
    label = (loop.get("label") or "").strip()
    if label:
        return label
    return (loop.get("conversationId") or "")[:8]


def notify_drop(loop: dict, reason: str) -> None:
    name = heading(loop)
    body = f"{name}: {reason}"
    log(f"PIPE DROPPED {loop.get('conversationId')} {body}")
    try:
        subprocess.run(
            ["notify-send", "-u", "critical", "-a", "Looper", "Looper pipe dropped", body],
            timeout=5,
            check=False,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
        )
    except OSError:
        return


def set_holding(conversation_id: str, holding: bool) -> dict | None:
    encoded = urllib.parse.quote(conversation_id, safe="")
    status, payload = post_json(f"/api/loops/{encoded}/pipe", {"holding": holding})
    if status != 200:
        return None
    loop = payload.get("loop")
    return loop if isinstance(loop, dict) else payload


def heartbeat(conversation_id: str, message: str) -> None:
    now = time.time()
    last = _last_heartbeat.get(conversation_id, 0)
    if now - last < HEARTBEAT_S:
        return
    _last_heartbeat[conversation_id] = now
    log(message)


def watch_pipe(loop: dict, now_ms: int) -> None:
    conversation_id = loop.get("conversationId") or ""
    started = loop.get("waitStartedAt")
    if not conversation_id or started is None:
        return
    if due(loop, now_ms):
        return
    if now_ms < started + GRACE_MS:
        return
    pid = waiter_pid(conversation_id)
    ppid = waiter_ppid(pid) if pid is not None else None
    holding = pid is not None and ppid is not None and ppid != 1
    dropped = loop.get("pipeDroppedAt") is not None
    if holding:
        if dropped:
            set_holding(conversation_id, True)
            log(f"pipe recovered {conversation_id} pid={pid} ppid={ppid}")
        heartbeat(
            conversation_id,
            f"pipe alive {conversation_id} pid={pid} ppid={ppid} heading={heading(loop)!r}",
        )
        return
    reason = "no stop.py"
    if pid is not None and ppid == 1:
        reason = f"orphaned stop.py pid={pid}"
    elif pid is not None:
        reason = f"stop.py pid={pid} ppid={ppid}"
    if not dropped:
        updated = set_holding(conversation_id, False)
        if updated and updated.get("pipeDroppedAt"):
            notify_drop(loop, reason)
        elif updated is None:
            log(f"pipe drop report failed {conversation_id} {reason}")
        return
    heartbeat(
        conversation_id,
        f"pipe still down {conversation_id} {reason} heading={heading(loop)!r}",
    )


def run_agent(loop: dict) -> None:
    workspace = (loop.get("workspaceRoot") or "").strip()
    prompt = (loop.get("prompt") or "").strip()
    conversation_id = loop.get("conversationId") or ""
    if not workspace or not prompt or not conversation_id:
        log(f"skip {conversation_id}: missing workspace or prompt")
        return
    command = [
        AGENT,
        "-p",
        "--trust",
        "--force",
        "--workspace",
        workspace,
        "--resume",
        conversation_id,
        prompt,
    ]
    log_path = f"/tmp/looper-wake-{conversation_id}.log"
    try:
        log_file = open(log_path, "ab")
    except OSError as error:
        log(f"cannot open {log_path}: {error}")
        return
    try:
        proc = subprocess.Popen(
            command,
            stdout=log_file,
            stderr=subprocess.STDOUT,
            start_new_session=True,
        )
    except OSError as error:
        log_file.close()
        log(f"cursor-agent failed to start {conversation_id}: {error}")
        return
    log_file.close()
    log(f"start {conversation_id} pid {proc.pid} log {log_path}")


def tick() -> None:
    try:
        payload = get_json("/api/loops")
    except (urllib.error.URLError, TimeoutError, json.JSONDecodeError) as error:
        log(f"loops fetch failed: {error}")
        return
    now_ms = int(time.time() * 1000)
    for loop in payload.get("loops") or []:
        watch_pipe(loop, now_ms)
        conversation_id = loop.get("conversationId") or ""
        if not conversation_id or not due(loop, now_ms):
            continue
        if waiter_alive(conversation_id):
            continue
        if not (loop.get("workspaceRoot") or "").strip() or not (loop.get("prompt") or "").strip():
            log(f"skip {conversation_id}: missing workspace or prompt")
            continue
        encoded = urllib.parse.quote(conversation_id, safe="")
        status, fired = post_json(f"/api/loops/{encoded}/fire")
        if status != 200:
            continue
        run_agent(fired)


def main() -> None:
    os.environ["PATH"] = (
        os.path.expanduser("~/.local/bin") + ":" + os.environ.get("PATH", "")
    )
    lock = open(LOCK_PATH, "w", encoding="utf-8")
    try:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
    except BlockingIOError:
        log("already running")
        return
    lock.write(str(os.getpid()) + "\n")
    lock.flush()
    log("wake started")
    while True:
        tick()
        time.sleep(POLL_S)


if __name__ == "__main__":
    main()
