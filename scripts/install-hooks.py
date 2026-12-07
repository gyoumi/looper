#!/usr/bin/env python3
import json
from pathlib import Path

HOOKS_PATH = Path.home() / ".cursor" / "hooks.json"
ROOT = Path(__file__).resolve().parent.parent
SESSION = str(ROOT / "hooks" / "session-start.py")
STOP = str(ROOT / "hooks" / "stop.py")

SESSION_HOOK = {"command": SESSION}
STOP_HOOK = {"command": STOP, "loop_limit": None, "timeout": 1209600}


def is_looper_hook(command: str) -> bool:
    if not command:
        return False
    try:
        resolved = Path(command).resolve()
    except OSError:
        return False
    return resolved in {
        Path(SESSION).resolve(),
        Path(STOP).resolve(),
    }


def without_looper(entries: list) -> list:
    kept = []
    for entry in entries:
        command = entry.get("command", "") if isinstance(entry, dict) else ""
        if is_looper_hook(command):
            continue
        kept.append(entry)
    return kept


def main() -> None:
    HOOKS_PATH.parent.mkdir(parents=True, exist_ok=True)
    if HOOKS_PATH.exists():
        data = json.loads(HOOKS_PATH.read_text(encoding="utf-8"))
    else:
        data = {"version": 1, "hooks": {}}

    if not isinstance(data, dict):
        data = {"version": 1, "hooks": {}}
    hooks = data.setdefault("hooks", {})
    if not isinstance(hooks, dict):
        hooks = {}
        data["hooks"] = hooks
    data["version"] = 1

    session = without_looper(list(hooks.get("sessionStart") or []))
    session.append(SESSION_HOOK)
    hooks["sessionStart"] = session

    stop = without_looper(list(hooks.get("stop") or []))
    stop.append(STOP_HOOK)
    hooks["stop"] = stop

    text = json.dumps(data, indent=2) + "\n"
    if HOOKS_PATH.exists() and HOOKS_PATH.read_text(encoding="utf-8") == text:
        print(f"hooks already installed -> {HOOKS_PATH}")
        return
    HOOKS_PATH.write_text(text, encoding="utf-8")
    print(f"installed Cursor hooks -> {HOOKS_PATH}")


if __name__ == "__main__":
    main()
