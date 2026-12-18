# Dispatch

- Status: paused
- Started: 2026-09-03
- Updated: 2026-12-18

## Plan
Kick off and watch coding work on your own machine from anywhere. **Scoped in a design
discussion on 2026-09-03, never started** — captured here so it's resumable by name.

**Origin:** the user asked for "something similar to the GitHub Copilot app", which was
narrowed to the **Copilot coding agent / Agents dashboard** (type a task, pick a repo, it
works in a sandbox, comes back with a PR; you watch sessions and steer) — not Copilot
mobile chat, not Copilot CLI, not consumer Microsoft Copilot.

**The essence to copy is remote dispatch**, not the agent: code lives on a machine, you
interact from anywhere, the output is a reviewable artifact (PR + session log). Mapped onto
this setup:
- The "sandbox" is **the user's own machine**, the one with `~/code`, the credentials, and
  this memory server.
- The "app" is a web UI reached over Tailscale from a laptop or phone — i.e. it rides
  [[memory-deck]]'s `serve`, with the memory dashboard as its home screen.
- A task runs as **Claude Code headless** (`claude -p` / Agent SDK) in the target project
  dir, so hooks, MCP servers, project memory and permissions are all the *real* ones.
  **We are not rebuilding the agent — this is a dispatcher + session viewer.**
- Output is a git branch/PR plus the transcript, plus — the distinctive bit — the
  decisions/learnings/issues the run wrote into project memory.

**Why this is defensible rather than a worse clone:** Anthropic's cloud sessions run in
*their* sandbox with *their* environment. This runs on *your* box with your full local
setup and your memory layer. That's the whole differentiator, and it's also why the
"transcript portability" problem shrinks to "render the JSONL for sessions this dispatcher
itself started" instead of the general case in [[session-port]].

**v1 scope:** task inbox → pick project → run `claude -p` with streaming JSON in that dir →
live session view → done state showing the diff, the PR link, and the memory entries
written. Queue of one at a time to start.

**Open question that must be answered first (it changes the UI weighting):** is the primary
use *"kick off work from my phone while away"* (submit-and-forget) or *"review and steer
sessions from a second machine"* (live steering)? Don't build until this is decided.

**Hard dependency:** the local box stays on and reachable (Tailscale / always-on Mac). The
whole design leans on that assumption — confirm it holds before starting.

**Status caveat:** this is the most speculative of the three and the largest. [[memory-deck]]
is the prerequisite and stands on its own; build that first and only then judge whether
this is still wanted.

## Todos
- [ ] BLOCKING: decide primary use — submit-and-forget vs live steering (changes the whole UI)
- [ ] Confirm the always-on/reachable-box assumption (Tailscale or equivalent)
- [ ] Task inbox + project picker
- [ ] Run `claude -p` with `--output-format stream-json` in the target project dir
- [ ] Live session view (streaming)
- [ ] Done state: diff, branch/PR link, and memory entries the run wrote
- [ ] Queue: strictly one task at a time for v1

## Progress log
- 2026-09-03: scoped in design discussion; "dispatcher not agent" settled, primary-use question left open. Not started.
- 2026-12-18: recorded as an initiative; still not started, and gated behind [[memory-deck]].
