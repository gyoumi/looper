#!/usr/bin/env python3
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
ENSURE_UP = ROOT / "scripts" / "ensure-up.sh"

raw = sys.stdin.read()
try:
    payload = json.loads(raw) if raw.strip() else {}
except json.JSONDecodeError:
    print("{}")
    raise SystemExit(0)

conversation_id = (
    payload.get("conversation_id") or payload.get("session_id") or ""
)
if not conversation_id:
    print("{}")
    raise SystemExit(0)

print(
    json.dumps(
        {
            "additional_context": (
                "This chat's Looper conversation_id is "
                f"{conversation_id}. Pass that id when starting or stopping "
                "a loop at http://127.0.0.1:3848. Start Looper only if that "
                f"URL is down: bash {ENSURE_UP}"
            )
        }
    )
)
