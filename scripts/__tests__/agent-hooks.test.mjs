// Proof that the Claude Code quality-gate hooks in .claude/hooks/ send their feedback on the channel the
// harness reads (exit 2 + stderr) and stay quiet otherwise.
//
// Each case pipes a payload into the REAL hook script, run against a throwaway git repository. Only the two
// slow, host-dependent tools are stubbed: node_modules/eslint/bin/eslint.js (fails on the marker LINT_BREAK)
// and node_modules/astro/bin/astro.mjs (fails on the marker TYPE_BREAK). git, node, `npm test` and the hook
// scripts are real. Run with: node --test scripts/__tests__/agent-hooks.test.mjs

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, before, describe, it } from "node:test";

const REPO_ROOT = join(import.meta.dirname, "..", "..");
const HOOKS = join(REPO_ROOT, ".claude", "hooks");
const LINT = join(HOOKS, "lint-edited-file.mjs");
const STOP = join(HOOKS, "end-of-turn.mjs");

const scratch = mkdtempSync(join(tmpdir(), "agent-hooks-"));
let counter = 0;
const fresh = (label) => {
  counter += 1;
  const dir = join(scratch, `${label}-${String(counter)}`);
  mkdirSync(dir, { recursive: true });
  return dir;
};

const write = (dir, rel, content) => {
  const file = join(dir, rel);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, content);
  return file;
};

const git = (cwd, ...args) => {
  const r = spawnSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.com", ...args], {
    cwd,
    encoding: "utf8",
  });
  assert.equal(r.status, 0, `git ${args.join(" ")} failed: ${r.stderr}`);
  return r.stdout;
};

const ESLINT_STUB = `
import { appendFileSync, existsSync, readFileSync } from "node:fs";
const args = process.argv.slice(2);
if (process.env.STUB_LOG) appendFileSync(process.env.STUB_LOG, JSON.stringify({ tool: "eslint", args }) + "\\n");
const files = [];
for (let i = 0; i < args.length; i++) {
  if (args[i] === "--rule") i++;
  else if (!args[i].startsWith("--")) files.push(args[i]);
}
let failed = false;
for (const f of files) {
  if (existsSync(f) && readFileSync(f, "utf8").includes("LINT_BREAK")) {
    console.log(f + "\\n  1:1  error  Unexpected LINT_BREAK marker  no-lint-break");
    failed = true;
  }
}
process.exit(failed ? 1 : 0);
`;

const ASTRO_STUB = `
import { appendFileSync, readFileSync } from "node:fs";
const args = process.argv.slice(2);
if (process.env.STUB_LOG) appendFileSync(process.env.STUB_LOG, JSON.stringify({ tool: "astro", args }) + "\\n");
if (args[0] !== "check") process.exit(0);
const bad = ["src/ok.ts", "src/new.ts"].filter((f) => {
  try { return readFileSync(f, "utf8").includes("TYPE_BREAK"); } catch { return false; }
});
for (const f of bad) console.log(f + ":1:1 - error ts(2322): TYPE_BREAK marker");
process.exit(bad.length ? 1 : 0);
`;

let template;

before(() => {
  template = fresh("template");
  write(template, "package.json", JSON.stringify({ scripts: { test: 'node --test "src/**/*.test.ts"' } }));
  write(template, ".gitignore", "node_modules/\n.astro/\n");
  write(template, "README.md", "# demo\n");
  write(template, "src/ok.ts", "export const ok = 1;\n");
  write(
    template,
    "src/ok.test.ts",
    'import assert from "node:assert/strict";\nimport { test } from "node:test";\ntest("ok", () => { assert.equal(1, 1); });\n',
  );
  write(template, "node_modules/eslint/bin/eslint.js", ESLINT_STUB);
  write(template, "node_modules/astro/bin/astro.mjs", ASTRO_STUB);
  write(template, ".astro/types.d.ts", "// generated\n");
  git(template, "init", "-q", "-b", "main");
  git(template, "config", "core.autocrlf", "false");
  git(template, "add", "-A");
  git(template, "commit", "-q", "-m", "init");
});

after(() => {
  rmSync(scratch, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
});

/** A fresh checkout (copy of the template, .git included) plus an isolated env for hook runs. */
function setup(label = "repo") {
  const dir = fresh(label);
  cpSync(template, dir, { recursive: true });
  const home = fresh("home"); // TMPDIR for the checkout registry, STUB_LOG for tool calls
  const log = join(home, "stub.log");
  const env = { ...process.env, TMPDIR: home, TEMP: home, TMP: home, STUB_LOG: log };
  delete env.NODE_TEST_CONTEXT;
  delete env.NODE_ENV;
  delete env.CLAUDE_PROJECT_DIR;
  const calls = () =>
    existsSync(log)
      ? readFileSync(log, "utf8")
          .split("\n")
          .filter(Boolean)
          .map((l) => JSON.parse(l))
      : [];
  return { dir, home, env, calls };
}

function hook(script, payload, { cwd, env }) {
  const input = typeof payload === "string" ? payload : JSON.stringify(payload);
  const r = spawnSync(process.execPath, [script], { cwd, env, input, encoding: "utf8", timeout: 120_000 });
  return { status: r.status, stdout: r.stdout, stderr: r.stderr };
}

const edit = (dir, file, extra = {}) => ({
  hook_event_name: "PostToolUse",
  session_id: "sess-1",
  cwd: dir,
  tool_name: "Edit",
  tool_input: { file_path: file },
  ...extra,
});
const stop = (dir, extra = {}) => ({ hook_event_name: "Stop", session_id: "sess-1", cwd: dir, ...extra });

describe("lint-edited-file.mjs (PostToolUse Write|Edit)", { concurrency: 4 }, () => {
  it("blocks with exit 2 on stderr when the edited file has a lint error, naming file and problem", () => {
    const { dir, env } = setup();
    const file = write(dir, "src/bad.ts", "export const x = 1; // LINT_BREAK\n");
    const r = hook(LINT, edit(dir, file), { cwd: dir, env });
    assert.equal(r.status, 2);
    assert.match(r.stderr, /src\/bad\.ts/);
    assert.match(r.stderr, /LINT_BREAK/);
    assert.equal(r.stdout, "");
  });

  it("lints only the edited file, report-only, with the Prettier rule off", () => {
    const { dir, env, calls } = setup();
    const file = write(dir, "src/ok.ts", "export const ok = 2;\n");
    const r = hook(LINT, edit(dir, file), { cwd: dir, env });
    assert.equal(r.status, 0);
    assert.equal(r.stderr, "");
    const [call, ...rest] = calls();
    assert.equal(rest.length, 0);
    assert.deepEqual(call.args, ["--quiet", "--rule", "prettier/prettier: off", "src/ok.ts"]);
    assert.ok(!call.args.includes("--fix"));
  });

  it("covers .astro and .mjs files", () => {
    const { dir, env } = setup();
    for (const rel of ["src/pages/p.astro", "scripts/s.mjs"]) {
      const file = write(dir, rel, "// LINT_BREAK\n");
      assert.equal(hook(LINT, edit(dir, file), { cwd: dir, env }).status, 2, rel);
    }
  });

  it("passes files it does not cover, files under .claude/, and missing files", () => {
    const { dir, env, calls } = setup();
    const md = write(dir, "README.md", "LINT_BREAK\n");
    const managed = write(dir, ".claude/skills/x/helper.mjs", "// LINT_BREAK\n");
    assert.equal(hook(LINT, edit(dir, md), { cwd: dir, env }).status, 0);
    assert.equal(hook(LINT, edit(dir, managed), { cwd: dir, env }).status, 0);
    assert.equal(hook(LINT, edit(dir, join(dir, "src", "nope.ts")), { cwd: dir, env }).status, 0);
    assert.equal(calls().length, 0);
  });

  it("passes empty, unparseable and path-less payloads", () => {
    const { dir, env, calls } = setup();
    for (const payload of [
      "{}",
      "not json",
      "",
      "null",
      "[]",
      { cwd: dir, tool_input: {} },
      { cwd: dir, tool_input: { file_path: "" } },
      { cwd: dir, tool_input: { notebook_path: join(dir, "n.ipynb") } },
      { cwd: dir, tool_name: "Edit" },
    ]) {
      const r = hook(LINT, payload, { cwd: dir, env });
      assert.equal(r.status, 0, JSON.stringify(payload));
      assert.equal(r.stderr, "");
    }
    assert.equal(calls().length, 0);
  });

  it("resolves a relative path against the payload cwd", () => {
    const { dir, env } = setup();
    write(dir, "src/bad.ts", "// LINT_BREAK\n");
    const elsewhere = fresh("elsewhere");
    const r = hook(LINT, edit(dir, "src/bad.ts"), { cwd: elsewhere, env });
    assert.equal(r.status, 2);
    assert.match(r.stderr, /src\/bad\.ts/);
  });

  it("checks the checkout of the edited file, not $CLAUDE_PROJECT_DIR", () => {
    const a = setup("a");
    const b = setup("b");
    write(b.dir, "src/bad.ts", "// LINT_BREAK\n");
    const env = { ...a.env, CLAUDE_PROJECT_DIR: b.dir };
    const clean = write(a.dir, "src/ok.ts", "export const ok = 3;\n");
    assert.equal(hook(LINT, edit(a.dir, clean), { cwd: a.dir, env }).status, 0);
    const bad = write(a.dir, "src/bad.ts", "// LINT_BREAK\n");
    assert.equal(hook(LINT, edit(a.dir, bad), { cwd: a.dir, env }).status, 2);
  });

  it("skips a broken file of another repository", () => {
    const a = setup("a");
    const b = setup("b");
    const foreign = write(b.dir, "src/bad.ts", "// LINT_BREAK\n");
    const r = hook(LINT, edit(a.dir, foreign), { cwd: a.dir, env: a.env });
    assert.equal(r.status, 0);
    assert.equal(a.calls().length, 0);
  });

  it("fails visibly when ESLint is not installed", () => {
    const { dir, env } = setup();
    rmSync(join(dir, "node_modules", "eslint"), { recursive: true, force: true });
    const file = write(dir, "src/ok.ts", "export const ok = 4;\n");
    const r = hook(LINT, edit(dir, file), { cwd: dir, env });
    assert.equal(r.status, 2);
    assert.match(r.stderr, /ESLint is not installed/);
    assert.match(r.stderr, /src\/ok\.ts/);
  });

  it("accepts a Windows path with backslashes", { skip: process.platform !== "win32" }, () => {
    const { dir, env } = setup();
    const file = write(dir, "src/bad.ts", "// LINT_BREAK\n").replaceAll("/", "\\");
    assert.equal(hook(LINT, edit(dir, file), { cwd: dir, env }).status, 2);
  });
});

describe("end-of-turn.mjs (Stop)", { concurrency: 4 }, () => {
  it("exits 0 without running any check when nothing changed", () => {
    const { dir, env, calls } = setup();
    const r = hook(STOP, stop(dir), { cwd: dir, env });
    assert.equal(r.status, 0);
    assert.equal(r.stderr, "");
    assert.equal(calls().length, 0);
  });

  it("exits 0 without running any check when only uncovered files changed", () => {
    const { dir, env, calls } = setup();
    write(dir, "README.md", "# changed\n");
    assert.equal(hook(STOP, stop(dir), { cwd: dir, env }).status, 0);
    assert.equal(calls().length, 0);
  });

  it("passes a clean change and lints it with the full config (Prettier rule on)", () => {
    const { dir, env, calls } = setup();
    write(dir, "src/ok.ts", "export const ok = 5;\n");
    const r = hook(STOP, stop(dir), { cwd: dir, env });
    assert.equal(r.status, 0, r.stderr);
    assert.equal(r.stderr, "");
    const lint = calls().find((c) => c.tool === "eslint");
    assert.deepEqual(lint?.args, ["--quiet", "src/ok.ts"]);
    assert.ok(calls().some((c) => c.tool === "astro" && c.args[0] === "check"));
  });

  it("blocks a lint error written straight to disk (no per-edit payload) and names the file", () => {
    const { dir, env } = setup();
    write(dir, "src/new.ts", "// LINT_BREAK\n");
    const r = hook(STOP, stop(dir), { cwd: dir, env });
    assert.equal(r.status, 2);
    assert.match(r.stderr, /src\/new\.ts/);
    assert.match(r.stderr, /LINT_BREAK/);
  });

  it("blocks a failing unit test", () => {
    const { dir, env } = setup();
    write(
      dir,
      "src/ok.test.ts",
      'import assert from "node:assert/strict";\nimport { test } from "node:test";\ntest("ok", () => { assert.equal(1, 2); });\n',
    );
    const r = hook(STOP, stop(dir), { cwd: dir, env });
    assert.equal(r.status, 2);
    assert.match(r.stderr, /npm test/);
  });

  it("blocks a type error reported by astro check", () => {
    const { dir, env } = setup();
    write(dir, "src/ok.ts", "export const ok: string = 1; // TYPE_BREAK\n");
    const r = hook(STOP, stop(dir), { cwd: dir, env });
    assert.equal(r.status, 2);
    assert.match(r.stderr, /astro check/);
    assert.match(r.stderr, /TYPE_BREAK/);
  });

  it("lets the agent finish on the retry (stop_hook_active / loop_count) even while the error is present", () => {
    const { dir, env, calls } = setup();
    write(dir, "src/new.ts", "// LINT_BREAK\n");
    assert.equal(hook(STOP, stop(dir), { cwd: dir, env }).status, 2);
    const before = calls().length;
    assert.equal(hook(STOP, stop(dir, { stop_hook_active: true }), { cwd: dir, env }).status, 0);
    assert.equal(hook(STOP, stop(dir, { loop_count: 1 }), { cwd: dir, env }).status, 0);
    assert.equal(calls().length, before, "the retry must not run any check");
  });

  it("passes empty, unparseable and path-less payloads", () => {
    const { dir, env } = setup();
    for (const payload of ["{}", "not json", "", "null"]) {
      assert.equal(hook(STOP, payload, { cwd: dir, env }).status, 0, JSON.stringify(payload));
    }
  });

  it("fails visibly when ESLint or Astro is not installed", () => {
    const noEslint = setup();
    rmSync(join(noEslint.dir, "node_modules", "eslint"), { recursive: true, force: true });
    write(noEslint.dir, "src/ok.ts", "export const ok = 6;\n");
    const r1 = hook(STOP, stop(noEslint.dir), { cwd: noEslint.dir, env: noEslint.env });
    assert.equal(r1.status, 2);
    assert.match(r1.stderr, /ESLint is not installed/);

    const noAstro = setup();
    rmSync(join(noAstro.dir, "node_modules", "astro"), { recursive: true, force: true });
    write(noAstro.dir, "src/ok.ts", "export const ok = 7;\n");
    const r2 = hook(STOP, stop(noAstro.dir), { cwd: noAstro.dir, env: noAstro.env });
    assert.equal(r2.status, 2);
    assert.match(r2.stderr, /astro check/);
  });

  it("checks the session's checkout, not $CLAUDE_PROJECT_DIR", () => {
    const a = setup("a");
    const b = setup("b");
    write(b.dir, "src/new.ts", "// LINT_BREAK\n");
    write(a.dir, "src/ok.ts", "export const ok = 8;\n");
    const r = hook(STOP, stop(a.dir), { cwd: a.dir, env: { ...a.env, CLAUDE_PROJECT_DIR: b.dir } });
    assert.equal(r.status, 0, r.stderr);
  });

  it("sweeps an edit made in a sibling worktree that the per-edit hook registered", () => {
    const { dir, env } = setup();
    const wt = join(fresh("wt"), "sibling");
    git(dir, "worktree", "add", "-q", "-b", "side", wt);
    cpSync(join(dir, "node_modules"), join(wt, "node_modules"), { recursive: true });
    mkdirSync(join(wt, ".astro"), { recursive: true });
    writeFileSync(join(wt, ".astro", "types.d.ts"), "// generated\n");
    // Per-edit hook sees a clean edit in the sibling worktree and registers it for this session.
    const clean = write(wt, "src/ok.ts", "export const ok = 9;\n");
    assert.equal(hook(LINT, edit(dir, clean), { cwd: dir, env }).status, 0);
    // A later rewrite through a shell command bypasses the per-edit hook; the Stop hook (cwd = main checkout) still finds it.
    write(wt, "src/new.ts", "// LINT_BREAK\n");
    const r = hook(STOP, stop(dir), { cwd: dir, env });
    assert.equal(r.status, 2);
    assert.match(r.stderr, /src\/new\.ts/);
  });
});

describe("settings.json wiring", () => {
  const settings = JSON.parse(readFileSync(join(REPO_ROOT, ".claude", "settings.json"), "utf8"));
  const entries = Object.entries(settings.hooks).flatMap(([event, groups]) =>
    groups.flatMap((g) => g.hooks.map((h) => ({ event, matcher: g.matcher, ...h }))),
  );
  const ours = entries.filter((h) => h.command.includes(".claude/hooks/"));

  it("registers the per-edit lint on Write|Edit and the sweep on Stop, with timeouts in seconds", () => {
    const perEdit = ours.find((h) => h.command.includes("lint-edited-file.mjs"));
    const sweep = ours.find((h) => h.command.includes("end-of-turn.mjs"));
    assert.equal(perEdit?.event, "PostToolUse");
    assert.equal(perEdit.matcher, "Write|Edit");
    assert.equal(sweep?.event, "Stop");
    for (const h of ours) {
      assert.ok(h.timeout >= 30 && h.timeout <= 300, `${h.command}: timeout ${String(h.timeout)} is not in seconds`);
      assert.equal(h.shell, "bash");
    }
  });

  it("keeps the existing Prettier hook", () => {
    assert.ok(entries.some((h) => h.event === "PostToolUse" && h.command.includes("format-edited-file.mjs")));
  });

  it("every command reaches its script from a checkout when $CLAUDE_PROJECT_DIR is nonexistent", () => {
    const { dir, env } = setup();
    cpSync(HOOKS, join(dir, ".claude", "hooks"), { recursive: true });
    const bash =
      process.platform === "win32" && existsSync("C:\\Program Files\\Git\\bin\\bash.exe")
        ? "C:\\Program Files\\Git\\bin\\bash.exe"
        : "bash";
    assert.ok(ours.length >= 2);
    for (const h of ours) {
      const r = spawnSync(bash, ["-c", h.command], {
        cwd: dir,
        env: { ...env, CLAUDE_PROJECT_DIR: join(dir, "does-not-exist") },
        input: "{}",
        encoding: "utf8",
      });
      assert.equal(r.status, 0, `${h.command}\n${r.stderr}`);
    }
  });
});
