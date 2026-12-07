# Looper

Looper is a local Next.js app in Docker. It remembers which Cursor chats are looping
and pokes them when they try to stop.

Looper listens on http://127.0.0.1:3848. The UI is a warm brown and amber
dashboard with Fraunces headings and Figtree body text.

Loops persist in `data/loops.json` on the bind mount. Restarting the container
restores them. There is still no database. Many chats can loop at once, keyed
by Cursor `conversation_id`.

## Run it

Do not start a second instance. If Looper might already be up, run:

```bash
bash ./scripts/ensure-up.sh
```

The script curls http://127.0.0.1:3848/api/loops first. If that answers, it
starts the host waker if needed and exits. It does not rewrite
`~/.cursor/hooks.json`. If Looper is down, it starts the existing container
or runs `docker compose -p looper up -d`, then installs hooks once.

For a daily run, from the folder:

```bash
cd <repo-root>
docker compose up
```

There is one container. The compose project name is `looper` and the container name
is `looper`.

Open http://127.0.0.1:3848.

## API

| Method | Path | What it does |
| --- | --- | --- |
| GET | `/api/loops` | Returns `{ "loops": Loop[] }` |
| GET | `/api/loops/{conversationId}` | Returns `{ "loop" }` or 404 |
| PUT | `/api/loops/{conversationId}` | Starts or replaces a loop |
| PATCH | `/api/loops/{conversationId}` | Updates part of a loop |
| DELETE | `/api/loops/{conversationId}` | Deletes the loop, returns 204 |
| POST | `/api/loops/{conversationId}/claim` | Increments `roundsFired` and returns the loop; 404 if the loop is gone or capped |
| POST | `/api/loops/{conversationId}/fire` | Claims only when that loop's wait is due; 409 if it is not |
| POST | `/api/loops/{conversationId}/pipe` | Host waker reports whether `stop.py` is still holding this wait |
| POST | `/api/hooks/stop` | Stop-hook check. Returns the action (`idle` or `continue`) with optional `prompt` and `waitMs` |

PUT body:

```json
{
  "prompt": "Continue the loop. Poll CI and review comments, then report.",
  "title": "PR #42 CI checks",
  "label": "ci",
  "minIntervalSeconds": 120
}
```

Field rules:

- `prompt` is required on PUT. Everything else is optional.
- PUT on a new id creates the loop. PUT on an existing id updates `prompt`
  and, if sent, `title` and `label`. It keeps `minIntervalSeconds`,
  `nextFireAt`, `maxRounds`, `roundsFired`, `lastFiredAt`, `waitUntil`, and
  `waitStartedAt`.
  Change those with PATCH. A later PUT with `minIntervalSeconds: 120` does
  not reset a 10m wait the page already set.
- `title` is the Cursor chat or thread name, for example "PR #42 CI checks".
  It is optional on PUT and PATCH and defaults to empty.
- The card heading is `title`, else `label`, else the first 8 chars of
  `conversationId`. If both `title` and a different `label` are set, the label
  still shows as the small uppercase stage under the heading.
- `minIntervalSeconds` defaults to 0. The maximum is 172800 (48 hours). See
  Interval below.
- `nextFireAt` is an absolute time for the upcoming round, unix milliseconds
  or an ISO-8601 timestamp. Null means "use the interval". See Next fire below.
- `maxRounds` defaults to null, which means unlimited. See Rounds below.
- `prompt` can be changed later with PATCH. See Prompt below.
- A loop has these fields: `conversationId`, `prompt`, `title`, `label`,
  `minIntervalSeconds`, `nextFireAt` (number or null), `maxRounds` (number or
  null), `roundsFired`, `lastFiredAt` (number or null), `waitUntil` (number or
  null), `waitStartedAt` (number or null), `pipeDroppedAt` (number or null),
  `workspaceRoot`, `createdAt`, `updatedAt`.
  `waitUntil` and `waitStartedAt` are the cooldown stamped when the stop hook
  first asks after a round. Do not send them on PUT or PATCH. `pipeDroppedAt`
  is set by the host waker when Cursor is no longer holding that wait. Do not
  send it on PUT or PATCH. `workspaceRoot` is the Cursor folder the stop hook
  last reported; the host waker uses it.

Example:

```bash
curl -X PUT http://127.0.0.1:3848/api/loops/YOUR_CONVERSATION_ID \
  -H 'Content-Type: application/json' \
  -d '{"prompt":"Continue the loop. Poll CI and review comments, then report.","title":"PR #42 CI checks","label":"ci","minIntervalSeconds":120}'
```

## Rounds

- Null `maxRounds` means unlimited. The page shows "3 fired" when unlimited
  and "3 of 5" when capped. If a round has already been injected, the line
  appends a relative time, like " · 4m ago". If none have run, there is no
  extra clause.
- Rounds on the page is a dropdown. The first option is Unlimited
  (`maxRounds` null). Then 1, 2, 3, 5, 10, 20, 50, and 100. The last option
  is Custom. Custom reveals a number field. Type a positive integer and blur
  or press Enter to PATCH. A cap that is not in the preset list shows Custom
  with that number in the field. Picking a preset hides the field.
- Picking a preset sends a PATCH right away, but only if that cap is
  different from the current one. Re-selecting the same value, or blurring
  the custom field with the same number, does not request.
- Zero is invalid.
- The claim endpoint increments `roundsFired`. It returns 404 when the loop is gone
  or has reached its cap.
- `POST /api/loops/{id}/fire` claims only when the wait is due (the stop hook
  has armed `waitStartedAt`, and `nextFireAt` or `waitUntil` is in the past).
  409 means it is not due yet.
- `POST /api/loops/{id}/pipe` with `{ "holding": false }` stamps `pipeDroppedAt`
  if a wait is armed. `{ "holding": true }` clears it. The page shows a warning
  on that card. Repeating the same state does not change the timestamp.
- Cursor Stop (abort or error) deletes that chat's loop.

## Interval

Looper does not tick on a timer inside Docker. The chat's stop hook holds the
wait, then injects the prompt into the same composer. That hold can last up
to 14 days, which is also the Cursor hook timeout. If Cursor aborts the hook
before the wait is due, the host waker (`hooks/wake.py`, started by
`ensure-up.sh`) marks the pipe dropped and, only when the wait is actually
due, claims the round and runs `cursor-agent` in the stored `workspaceRoot`.
That CLI resume is a fallback, not the original tab. Cursor must stay logged
in on this machine. The same wait applies to the first fire. `nextFireAt`,
when set, wins over this pause.

- Interval on the page shares a tab with Next fire. The active tab is
  highlighted; the other control is hidden. Interval is a dropdown:
  Immediate (0 seconds), then 15s, 30s, 1m, 2m, 5m, 10m, 30m, 1h, 2h, 3h,
  6h, 12h, 24h, and 48h (172800 seconds, the max). The last option is Custom.
  Custom reveals a seconds field, 0 to 172800. Type an integer and blur or
  press Enter to PATCH. A wait that is not in the preset list shows Custom
  with that number in the field. Picking a preset hides the field.
- Switching to the Interval tab does not PATCH. The dropdown starts blank.
  Open it and pick a value to PATCH `{ "minIntervalSeconds": ..., "nextFireAt": null }`.
  Picking a preset sends that PATCH right away. Same interval while already
  in interval mode does not request.
- Changing the interval while a wait is running keeps the start time. A 5m
  wait with 2m left that you change to 30m has 27m left. If 8m of a 10m wait
  have passed and you change to 5m, the round is due immediately. Changing
  the interval while the thread is still running does not start a wait.
- Switching back to Next fire without picking an interval restores the
  current next-fire time.
- While the stop hook is waiting, the card shows an amber bar for time
  left. It starts full when the cooldown begins and drains from the right,
  with a waiting countdown. No bar means the thread is still running.
  Next fire uses the same bar once that wait has started.

## Next fire

Looper does not parse cron or natural-language schedules. The agent reads the
user's prompt, computes the next instant, and PATCHes `nextFireAt`. Example:
"every weekday at 11am" on a Friday becomes Monday 11:00, as unix ms or ISO.

- `nextFireAt` is unix milliseconds, or an ISO-8601 timestamp such as
  `2026-09-21T11:00:00+10:00`. Null clears it. The page Next fire tab is a
  datetime picker; it sends this same PATCH. Same value does not request.
- Switching to the Next fire tab does not PATCH. The picker starts blank.
  Choose a time to PATCH. Switching back to Interval without choosing a
  time restores the current interval.
- A set `nextFireAt` wins over `minIntervalSeconds`, including on the first
  fire. A time in the past is due immediately.
- Claim consumes `nextFireAt` (sets it back to null). After each round the
  agent must PATCH the following instant before it stops, or the next wait
  uses Interval as a pause after that stop. A later PUT does not clear a
  `nextFireAt` the page or a PATCH already set.
- The maximum is 14 days from now. There is no cron job. The stop hook holds
  the wait up to 14 days. If Cursor drops that hook, the host waker notices
  and the card shows a pipe warning. The waker only starts `cursor-agent`
  when a wait is due and no stop hook is still holding. Cursor must stay
  open and logged in. The hook timeout is 14 days.

## Prompt

- Short prompts stay on the card as click-to-edit. Click the text and it
  becomes a textarea.
- Oversized prompts (more than 480 characters, or more than 4 lines) show a
  condensed first line on the card plus a Full prompt hint. Click opens a
  dialog with the whole prompt. Long multi-step follow-up prompts use this.
- Blur (inline) or Save / Ctrl+Enter (Cmd+Enter on Mac, both) to save. The
  save is a PATCH with `{ "prompt": "..." }`, and only if the text changed.
  Clicking away or pressing Ctrl+Enter with the same prompt just closes the
  editor. Cancel, Close, Escape, or the dialog backdrop discards edits.
- Empty text does not save. It reverts to the old prompt.
- The new prompt is what the stop hook injects on this round and later rounds.

## Hooks

`scripts/install-hooks.py` writes the user hooks to `~/.cursor/hooks.json`.
It skips the write when the file already matches. `ensure-up.sh` calls it
only when it is starting Looper, not when Looper is already up. Rewriting
that file can abort a waiting stop hook.

- The `sessionStart` hook injects the `conversation_id`.
- The stop hook is `<repo-root>/hooks/stop.py`. It posts to
  `/api/hooks/stop` with `conversationId` (or `conversation_id`) and an optional
  `status`.
- On agent stop, if the chat is looping, the hook waits out `nextFireAt` when
  set, otherwise `minIntervalSeconds` after that stop, then injects the stored
  prompt. It holds that wait up to 14 days. It re-checks Looper every 15
  seconds so a Stop or a new `nextFireAt` is picked up. If Cursor cancels the
  hook, the hook exits without claiming. If Looper is down (container restart,
  compile), the hook retries every 15 seconds instead of ending the chat. The
  hook timeout is 14 days (1209600s). Cursor `loop_limit` is null.
- `ensure-up.sh` also starts `hooks/wake.py` on the host (one process). Every
  15 seconds it checks each waiting loop's `stop.py`. After a 45-second grace
  it reports a drop to `/api/loops/{id}/pipe`, stamps `pipeDroppedAt`, logs to
  `/tmp/looper-pipe.log`, and runs `notify-send`. A holding hook clears that
  stamp. Heartbeats for still-alive and still-down waits go to the same log
  every 15 minutes. When a wait is due and no stop hook is holding, the waker
  claims the round and runs `cursor-agent --resume` in the stored workspace.
  Logs: `/tmp/looper-wake.log` and `/tmp/looper-pipe.log`.
- The Looper page turns that card's border and a header status to the warn
  color. The browser tab title becomes `N pipe down · Looper`. If the page is
  open and notification permission is granted, the browser also alerts.
- User hooks run in the local IDE only. They do not run on cloud agents.

## Tests

Run the tests from the Node 22 Docker image:

```bash
npm test
```

This runs `lib/store.test.ts` and `lib/format.test.ts`.
