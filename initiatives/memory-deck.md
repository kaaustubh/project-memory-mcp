# MemoryDeck

- Status: paused
- Started: 2026-09-03
- Updated: 2026-12-18

## Plan
A browsable UI over project memory. **Scoped in a design discussion on 2026-09-03, never
started** — captured here so it's resumable by name.

**Decided: a local web app served by this server itself.** `serve` subcommand next to
`install`/`hook`/`recall` → `http://localhost:<port>`. Settled against the alternatives:
- *Not native.* The data is on disk, so anything useful needs local filesystem access,
  which a Node process we already ship has. Native buys nothing and costs code signing,
  packaging, Electron bloat.
- *Not hosted.* Would mean uploading memory somewhere, which cuts against files-as-truth.
- *Not a chat window.* Replicating the CLI means an agent loop, tool execution, permission
  prompts, hooks, MCP wiring, streaming — a worse version of what Anthropic already ships,
  moving under us on every release. The test for any screen: **does this show something the
  CLI can't show at a glance?** Chat fails it; an overview passes it.

**Why it falls out cheaply:** `index.js` already parses every file the UI would render.
`node:http` + one static HTML file (vanilla, or Preact from one inline script) keeps the
zero-hard-dependency posture — no bundler, no framework. Expose **JSON endpoints that
mirror the MCP tools 1:1** (`GET /projects`, `GET /issues?q=`, `POST /decision`) so the UI
and the agents share one code path and can't drift. Cross-machine access falls out for
free: run `serve` on the box that has the repos, open it from any browser over Tailscale —
the laptop doesn't need the code cloned at all to *read* memory, which is a better answer
to the original portability question than [[session-port]]'s file shuffling.

**Four screens, in priority order:**
1. **Fleet view (home)** — one row per project from the root registry: status,
   last-touched (file mtimes), open-issue count, active initiatives, stale-status flags
   from `sync_registry`. The "what's going on across everything" page that doesn't exist today.
2. **Project page** — `## What this is`, then tabs: Decisions (timeline, newest first),
   Learnings, Open Issues (with a resolve button), Initiatives (rendered markdown with
   **live checkboxes that write back to the `.md`**). Inline add-decision / log-issue /
   add-learning forms calling the same handlers as the MCP tools.
3. **Search** — one box across all projects and all memory kinds. Keyword by default,
   semantic when the `.embeddings.json` cache exists (`embed()`/`cosine()` already exist).
   Highest-value screen: "have I solved this before" currently requires remembering to
   make a tool call.
4. **Initiatives board** — everything in flight across projects (active/paused/done) with
   todo progress. Answers "what did I leave half-done" — the exact failure that motivated v1.9.0.

**Later, optional: an "ask my memory" box.** Retrieve top-N memory items → one Messages API
call → answer with citations linking to the source bullet. No tools, no filesystem, no
agent loop — a RAG box, ~80 lines. The natural evolution of `recall`, and genuinely beyond
the CLI (whose context is per-project). Build after 1–3, and it **must** be optional: needs
an API key, and the rest of the UI has to work without one.

**Deliberately out of scope:** editing `AGENTS.md` as raw text (a textarea invites format
drift — the structured forms are the point), a transcript viewer, and auth/multi-user
(localhost only; Tailscale covers "my other machine").

Also the natural host for [[dispatch]]'s UI if that ever gets built.

## Todos
- [ ] `serve` subcommand — `node:http` + one static HTML page, no new deps
- [ ] JSON endpoints mirroring the MCP tool handlers 1:1 (shared code path, no drift)
- [ ] Screen 1: fleet view across all projects
- [ ] Screen 2: project page with write-back forms and live initiative checkboxes
- [ ] Screen 3: global search (keyword, semantic when the embeddings cache exists)
- [ ] Screen 4: initiatives board across projects
- [ ] Optional: "ask my memory" RAG box — must degrade cleanly with no API key

## Progress log
- 2026-09-03: scoped in design discussion; web-over-native and no-chat-window both settled. Not started.
- 2026-12-18: recorded as an initiative; still not started.
