# SessionPort

- Status: paused
- Started: 2026-09-03
- Updated: 2026-12-18

## Plan
Carry Claude Code conversations across machines. **Scoped in a design discussion on
2026-09-03, never started** — captured here so it's resumable by name.

**The problem, reduced to one thing: the path key.** Sessions live at
`~/.claude/projects/<cwd-with-slashes-as-dashes>/<session-uuid>.jsonl`. The project key is
derived from the absolute cwd, so cloning a repo to a different path on machine B makes
`claude --resume` look in a directory that doesn't exist and find nothing. Everything else
is already portable plain text. So "carry across machines" = **sync the files + remap the
path**, nothing more.

**Format facts (verified on disk 2026-09-03, not from docs):** each line is a message node
with `parentUuid`/`uuid` (it's a *tree*, not a list — that's how branching/rewind works),
plus `cwd`, `gitBranch`, `sessionId`, `version`. Other node types already seen:
`attachment`, `file-history-snapshot`, `last-prompt`. Alongside the per-project dirs:
`history.jsonl` (prompt history), `file-history/`, `plans/`, `tasks/`, `session-env/`.
Local scale at the time: 17 project keys, 71 MB total, one long session ~6 MB.

**Tier-1 scope (the agreed deliverable — do NOT build the transcript viewer):** two
subcommands on this server, matching the existing `argv[2]` pattern, zero new deps.
- `export-sessions <project>` → tarball of that project's `.jsonl` files + a manifest
  recording the original cwd.
- `import-sessions <tarball> --path /new/local/path` → writes into the correctly-encoded
  directory and rewrites the `cwd` field on each line. Then `claude -r` just works on B.

**Sharp edges decided up front:**
- The format is undocumented and shifts between releases (that's what `version` is for).
  Treat it as **opaque**: rewrite only `cwd`, preserve every other field verbatim.
- Tool results and file-history snapshots contain absolute paths in their *content*.
  Rewriting `cwd` alone is enough to resume; rewriting paths inside message text is
  optional and lossy — do prefix-substitution only, and flag it.
- **Secrets.** Transcripts contain pasted env vars and tokens from tool output. Any sync
  target must be private, and export needs a redaction pass (`sk-`, `ghp_`, `AKIA`, …).
  This is the one thing that could actually hurt a user.
- Do NOT sync `file-history/` or `session-env/` — per-machine.

**Deliberately deferred:** continuous sync (tier 2) and the transcript-browsing UI (tier 3).
Tier 3 overlaps [[memory-deck]], which is the better-justified build.

**Why this might never be needed:** Claude Code on the web already has cloud sessions, so a
first-party local↔cloud bridge could land first. Tier 1 stays useful regardless because
it's about *your* machines and *your* files.

## Todos
- [ ] `export-sessions <project>` — tarball + manifest recording the original cwd
- [ ] `import-sessions <tarball> --path <p>` — remap the dir name, rewrite `cwd` per line
- [ ] Redaction pass on export (`sk-`, `ghp_`, `AKIA`, `Bearer`) before anything leaves the machine
- [ ] Decide prefix-substitution for absolute paths inside tool-result content (lossy — flag, don't silently rewrite)
- [ ] Smoke test: export at path A, import to path B, confirm `claude -r <uuid>` actually resumes
- [ ] README changelog entry + `## Decisions` bullet

## Progress log
- 2026-09-03: scoped in design discussion (format verified on disk, tier-1 agreed). Not started.
- 2026-12-18: recorded as an initiative; still not started.
