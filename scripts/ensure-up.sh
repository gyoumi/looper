#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
URL="http://127.0.0.1:3848/api/loops"
export PATH="$HOME/.local/bin:/usr/local/bin:/usr/bin:$PATH"
# hooks need Python 3.10+; /usr/bin/python3 on macOS is 3.9
PYTHON=/opt/homebrew/bin/python3
[[ -x "$PYTHON" ]] || PYTHON=python3

start_wake() {
  if pgrep -f "$ROOT/hooks/wake.py" >/dev/null; then
    echo "wake already up"
    return
  fi
  nohup "$PYTHON" "$ROOT/hooks/wake.py" >>/tmp/looper-wake.log 2>&1 &
  echo "started wake $!"
}

if curl -sf --max-time 2 "$URL" >/dev/null; then
  echo "Looper already up"
  start_wake
  exit 0
fi

if docker inspect looper >/dev/null 2>&1; then
  running="$(docker inspect -f '{{.State.Running}}' looper 2>/dev/null || true)"
  if [[ "$running" == "true" ]]; then
    echo "Looper container is up, waiting for HTTP"
  else
    docker start looper >/dev/null
  fi
else
  docker compose -p looper -f "$ROOT/compose.yaml" up -d
fi

for _ in $(seq 1 60); do
  if curl -sf --max-time 2 "$URL" >/dev/null; then
    echo "Looper up"
    "$PYTHON" "$ROOT/scripts/install-hooks.py"
    start_wake
    exit 0
  fi
  sleep 1
done

echo "Looper did not become ready on $URL" >&2
exit 1
