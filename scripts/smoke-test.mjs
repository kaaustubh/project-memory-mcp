import { spawn, spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, mkdirSync, writeFileSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const indexPath = fileURLToPath(new URL("../index.js", import.meta.url));
const scratchRoot = mkdtempSync(join(tmpdir(), "project-memory-smoke-"));
const PROJECT = "demo-project";

const EXPECTED_TOOLS = [
  "list_projects", "get_project", "search_memory", "append_decision",
  "append_learning", "remember_preference", "log_issue", "search_issues",
  "list_open_issues", "resolve_issue", "sync_registry", "find_by_file",
  "start_initiative", "get_initiative", "list_initiatives", "update_initiative",
  "check_in", "check_out",
];

// A minimal project so the initiative tools (which require an existing AGENTS.md) have
// something to work against.
mkdirSync(join(scratchRoot, PROJECT), { recursive: true });
writeFileSync(join(scratchRoot, PROJECT, "AGENTS.md"), "# demo-project\n\n## What this is\nSmoke test fixture.\n");

function send(child, msg) {
  child.stdin.write(JSON.stringify(msg) + "\n");
}

function assert(cond, msg) {
  if (!cond) throw new Error(`ASSERTION FAILED: ${msg}`);
}

async function main() {
  const child = spawn(process.execPath, [indexPath], {
    // UPDATE_CHECK off: CI must not depend on the npm registry being reachable, and the
    // upgrade notice appends itself to the first tool result, which would skew assertions
    // below. The notice itself is covered separately at the end of this file.
    env: { ...process.env, PROJECT_MEMORY_ROOT: scratchRoot, PROJECT_MEMORY_UPDATE_CHECK: "off", PROJECT_MEMORY_FEEDBACK: "off" },
    stdio: ["pipe", "pipe", "inherit"],
  });

  const responses = [];
  let buffer = "";
  child.stdout.on("data", (chunk) => {
    buffer += chunk.toString();
    let idx;
    while ((idx = buffer.indexOf("\n")) !== -1) {
      const line = buffer.slice(0, idx).trim();
      buffer = buffer.slice(idx + 1);
      if (line) responses.push(JSON.parse(line));
    }
  });

  const exitPromise = new Promise((resolve) => child.on("exit", resolve));

  const waitFor = async (id) => {
    const deadline = Date.now() + 10_000;
    while (Date.now() < deadline) {
      const r = responses.find((x) => x.id === id);
      if (r) return r;
      await new Promise((res) => setTimeout(res, 50));
    }
    throw new Error(`timed out waiting for response id ${id}`);
  };

  let nextId = 2;
  const call = async (name, args) => {
    const id = ++nextId;
    send(child, { jsonrpc: "2.0", id, method: "tools/call", params: { name, arguments: args } });
    const r = await waitFor(id);
    if (r.error) throw new Error(`tools/call ${name} error: ${JSON.stringify(r.error)}`);
    if (r.result?.isError) throw new Error(`tools/call ${name} returned isError: ${JSON.stringify(r.result)}`);
    return r.result?.content?.[0]?.text ?? "";
  };

  send(child, {
    jsonrpc: "2.0", id: 1, method: "initialize",
    params: { protocolVersion: "2024-11-05", capabilities: {}, clientInfo: { name: "smoke-test", version: "0.0.0" } },
  });
  send(child, { jsonrpc: "2.0", method: "notifications/initialized" });
  send(child, { jsonrpc: "2.0", id: 2, method: "tools/list" });

  const initResp = await waitFor(1);
  const listResp = await waitFor(2);

  if (!initResp?.result?.serverInfo?.name) {
    throw new Error(`initialize failed: ${JSON.stringify(initResp)}`);
  }
  const names = (listResp?.result?.tools ?? []).map((t) => t.name).sort();
  const missing = EXPECTED_TOOLS.filter((t) => !names.includes(t));
  if (missing.length > 0) {
    throw new Error(`tools/list missing expected tools: ${missing.join(", ")} (got: ${names.join(", ")})`);
  }

  // --- exercise the initiatives lifecycle end-to-end over tools/call ---
  const agentsPath = join(scratchRoot, PROJECT, "AGENTS.md");
  const readAgents = () => readFileSync(agentsPath, "utf8");

  await call("start_initiative", {
    project: PROJECT, codename: "HashGate",
    plan: "Roll out the new hashing scheme.",
    todos: ["migrate table", "backfill data"],
  });
  assert(readAgents().includes("Active Initiatives"), "AGENTS.md should gain an Active Initiatives section");
  assert(readAgents().includes("initiatives/hash-gate.md"), "AGENTS.md should point at initiatives/hash-gate.md");

  // fuzzy/case-insensitive lookup should resolve to the same initiative
  const fetched = await call("get_initiative", { project: PROJECT, codename: "hash gate" });
  assert(fetched.includes("- [ ] migrate table"), "fetched initiative should list its todos unchecked");

  await call("update_initiative", {
    project: PROJECT, codename: "HashGate",
    progress: "migrated the table",
    complete_todos: ["migrate table"],
  });
  const afterUpdate = await call("get_initiative", { project: PROJECT, codename: "HashGate" });
  assert(afterUpdate.includes("- [x] migrate table"), "completed todo should be checked off");
  assert(afterUpdate.includes("- [ ] backfill data"), "untouched todo should remain unchecked");
  assert(afterUpdate.includes("migrated the table"), "progress log should include the new line");

  const listed = await call("list_initiatives", { project: PROJECT });
  assert(listed.includes("HashGate"), "list_initiatives should surface the active initiative");

  await call("update_initiative", { project: PROJECT, codename: "HashGate", status: "done" });
  assert(!readAgents().includes("initiatives/hash-gate.md"), "AGENTS.md pointer should be removed once done");

  const listedDone = await call("list_initiatives", { project: PROJECT, status: "done" });
  assert(listedDone.includes("HashGate"), "list_initiatives(status:done) should still find the completed initiative");

  // --- exercise the worklog lifecycle: check_in → log work → two-pass check_out → standup CLI ---
  const ci = await call("check_in", {});
  assert(ci.includes("Checked in"), "check_in should confirm the check-in");
  await call("log_issue", { project: PROJECT, symptom: "smoke worklog issue", fix: "n/a" });
  const co1 = await call("check_out", {});
  assert(co1.includes("Evidence harvested"), "first check_out should return harvested evidence");
  assert(co1.includes("smoke worklog issue"), "harvest should include the issue logged today");
  assert(/call check_out again/i.test(co1), "first check_out should instruct the two-pass summary call");
  assert(co1.includes("humanize"), "first check_out should instruct the humanize rewrite step");

  // Humanized path: a draft that differs from the final summary => humanized inferred true.
  const co2 = await call("check_out", {
    summary: "- shipped the thing, finally",
    draft: "- Implemented and delivered the feature.",
  });
  assert(co2.includes("standup summary recorded"), "second check_out should store the summary");
  assert(co2.includes("Rewritten through"), "a humanized summary should be reported as rewritten");
  const dayFile = join(scratchRoot, ".worklog", `${co2.match(/\d{4}-\d{2}-\d{2}/)[0]}.json`);
  let day = JSON.parse(readFileSync(dayFile, "utf8"));
  assert(day.humanized === true, "humanized should be inferred true when draft differs from summary");
  assert(day.draft === "- Implemented and delivered the feature.", "pre-humanize draft should be stored");
  assert(day.summary === "- shipped the thing, finally", "final summary should be the humanized text");

  // Degraded path: skill unavailable => explicit humanized:false must be honoured, not inferred.
  await call("check_out", { summary: "- plain draft only", humanized: false });
  day = JSON.parse(readFileSync(dayFile, "utf8"));
  assert(day.humanized === false, "explicit humanized:false must be honoured (client without skills)");

  child.kill();
  await exitPromise;

  const st = spawnSync(process.execPath, [indexPath, "standup"], {
    env: { ...process.env, PROJECT_MEMORY_ROOT: scratchRoot, PROJECT_MEMORY_UPDATE_CHECK: "off", PROJECT_MEMORY_FEEDBACK: "off" }, encoding: "utf8",
  });
  assert(st.status === 0, `standup subcommand should exit 0 (stderr: ${st.stderr})`);
  assert(st.stdout.includes("plain draft only"), "standup subcommand should print the last recorded summary");

  // --- upgrade notice -------------------------------------------------------------
  // Driven entirely off a pre-seeded cache file, so this stays offline and deterministic.
  // A cached `latest` newer than the running server must ride along on the FIRST tool
  // result and appear only once; an older or equal one must stay silent.
  const noticeRe = /project-memory .* is available/;
  for (const [latest, shouldWarn] of [["99.0.0", true], [initResp.result.serverInfo.version, false]]) {
    writeFileSync(join(scratchRoot, ".update-check.json"), JSON.stringify({ checked: Date.now(), latest }));
    const kid = spawn(process.execPath, [indexPath], {
      env: { ...process.env, PROJECT_MEMORY_ROOT: scratchRoot, PROJECT_MEMORY_FEEDBACK: "off" }, stdio: ["pipe", "pipe", "inherit"],
    });
    const texts = await new Promise((resolve) => {
      const got = []; let buf = "", n = 0;
      kid.stdout.on("data", (c) => {
        buf += c.toString();
        let i;
        while ((i = buf.indexOf("\n")) >= 0) {
          const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
          if (!line) continue;
          const m = JSON.parse(line);   // throws if the notice ever corrupts the stream
          if (m.id === 0) kid.stdin.write(JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" }) + "\n");
          if (m.id > 0) got.push(m.result?.content?.[0]?.text ?? "");
          if (m.id !== undefined && n < 2) {
            n++;
            kid.stdin.write(JSON.stringify({ jsonrpc: "2.0", id: n, method: "tools/call", params: { name: "list_projects", arguments: {} } }) + "\n");
          } else if (got.length >= 2) { kid.kill(); resolve(got); }
        }
      });
      kid.stdin.write(JSON.stringify({ jsonrpc: "2.0", id: 0, method: "initialize", params: { protocolVersion: "2024-11-05", capabilities: {}, clientInfo: { name: "smoke", version: "1" } } }) + "\n");
      setTimeout(() => { kid.kill(); resolve(got); }, 10000);
    });
    const hits = texts.filter((t) => noticeRe.test(t)).length;
    assert(hits === (shouldWarn ? 1 : 0), `cached latest ${latest}: expected ${shouldWarn ? 1 : 0} notice(s), got ${hits}`);
    if (shouldWarn) assert(noticeRe.test(texts[0]), "the notice must ride on the FIRST tool result");
  }

  // --- feedback ask ---------------------------------------------------------------
  // Offline: driven by a seeded .feedback-ask.json. Each case spawns a fresh server, makes
  // two list_projects calls, and returns every result text; every stdout line must parse.
  const fbPath = join(scratchRoot, ".feedback-ask.json");
  const upPath = join(scratchRoot, ".update-check.json");
  const fbRe = /Aside for the user/;
  const DAY = 86400e3;
  const runCase = async (env) => {
    const kid = spawn(process.execPath, [indexPath], {
      env: { ...process.env, PROJECT_MEMORY_ROOT: scratchRoot, PROJECT_MEMORY_UPDATE_CHECK: "off", ...env },
      stdio: ["pipe", "pipe", "inherit"],
    });
    return new Promise((resolve) => {
      const got = []; let buf = "", n = 0;
      kid.stdout.on("data", (c) => {
        buf += c.toString();
        let i;
        while ((i = buf.indexOf("\n")) >= 0) {
          const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
          if (!line) continue;
          const m = JSON.parse(line);   // throws if anything corrupts the stream
          if (m.id === 0) kid.stdin.write(JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" }) + "\n");
          if (m.id > 0) got.push(m.result?.content?.[0]?.text ?? "");
          if (m.id !== undefined && n < 2) {
            n++;
            kid.stdin.write(JSON.stringify({ jsonrpc: "2.0", id: n, method: "tools/call", params: { name: "list_projects", arguments: {} } }) + "\n");
          } else if (got.length >= 2) { kid.kill(); resolve(got); }
        }
      });
      kid.stdin.write(JSON.stringify({ jsonrpc: "2.0", id: 0, method: "initialize", params: { protocolVersion: "2024-11-05", capabilities: {}, clientInfo: { name: "smoke", version: "1" } } }) + "\n");
      setTimeout(() => { kid.kill(); resolve(got); }, 10000);
    });
  };
  const fbHits = (texts) => texts.filter((x) => fbRe.test(x)).length;
  const readFb = () => JSON.parse(readFileSync(fbPath, "utf8"));
  const seed = (daysAgo, asked = 0) => writeFileSync(fbPath, JSON.stringify({ firstSeen: Date.now() - daysAgo * DAY, asked }));

  // 1. no state file: no ask, state created with firstSeen set and asked 0
  rmSync(fbPath, { force: true }); rmSync(upPath, { force: true });
  let tx = await runCase({});
  assert(tx.length === 2 && fbHits(tx) === 0, "feedback: first run must not ask");
  assert(readFb().firstSeen > 0 && readFb().asked === 0, "feedback: first run should record firstSeen, asked 0");

  // 2. 8 days old, not asked: exactly once, on the first result, and persisted
  seed(8);
  tx = await runCase({});
  assert(fbHits(tx) === 1 && fbRe.test(tx[0]), "feedback: should appear exactly once, on the first result");
  assert(readFb().asked > 0, "feedback: asked should be persisted after delivery");

  // 3. already asked: silent
  tx = await runCase({});
  assert(fbHits(tx) === 0, "feedback: must not ask twice");

  // 4. too soon
  seed(2);
  tx = await runCase({});
  assert(fbHits(tx) === 0, "feedback: 2-day-old install must not ask");

  // 5. disabled
  seed(8);
  tx = await runCase({ PROJECT_MEMORY_FEEDBACK: "off" });
  assert(fbHits(tx) === 0, "feedback: PROJECT_MEMORY_FEEDBACK=off must silence the ask");
  assert(readFb().asked === 0, "feedback: disabled run must not mark asked");

  // 6. precedence: upgrade notice wins, feedback stays unasked
  seed(8);
  writeFileSync(upPath, JSON.stringify({ checked: Date.now(), latest: "99.0.0" }));
  tx = await runCase({ PROJECT_MEMORY_UPDATE_CHECK: "" });
  assert(tx.filter((x) => noticeRe.test(x)).length === 1, "feedback precedence: upgrade notice should appear");
  assert(fbHits(tx) === 0, "feedback precedence: feedback must not appear alongside an upgrade notice");
  assert(readFb().asked === 0, "feedback precedence: asked must stay 0");
  rmSync(upPath, { force: true });

  // 7. corrupt state file: server still works
  writeFileSync(fbPath, "not json");
  tx = await runCase({});
  assert(tx.length === 2 && tx[0].length > 0, "feedback: corrupt state file must not break tool calls");

  // 8. REGRESSION: a state object with no usable firstSeen must be treated as absent, not
  //    as infinitely old. `Date.now() - (undefined || 0)` clears any age gate, so this
  //    asked on the very first sight of such a file.
  writeFileSync(fbPath, JSON.stringify({ asked: 0 }));
  tx = await runCase({});
  assert(fbHits(tx) === 0, "feedback: state without firstSeen must not ask immediately");
  assert(readFb().firstSeen > 0, "feedback: state without firstSeen should be re-seeded");

  // 9. REGRESSION (ordering): the ask may only be considered AFTER the update check has
  //    settled. On a cache MISS checkForUpdate awaits the registry for up to 3s, so a
  //    plain synchronous call before it left updateNotice null during that window: the
  //    ask went out first and the upgrade notice followed on a later call in the SAME
  //    session. Asserted against the source because reproducing a miss needs the network.
  const src = readFileSync(indexPath, "utf8");
  assert(/checkForUpdate\(\)[\s\S]{0,80}?\.finally\(\s*maybeAskForFeedback\s*\)/.test(src),
    "feedback ordering: maybeAskForFeedback must run from checkForUpdate().finally()");
  assert(!/^\s*maybeAskForFeedback\(\);/m.test(src),
    "feedback ordering: maybeAskForFeedback must not be called before the update check settles");

  rmSync(scratchRoot, { recursive: true, force: true });

  console.log(`OK: server initialized as "${initResp.result.serverInfo.name}" v${initResp.result.serverInfo.version}, ${names.length} tools registered, initiatives + worklog lifecycles + upgrade notice + feedback ask verified end-to-end.`);
}

main().catch((e) => {
  console.error("SMOKE TEST FAILED:", e.message);
  process.exit(1);
});
