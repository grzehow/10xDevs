// Stop: sweep everything this turn changed before the agent finishes. One retry only.
//
// Mirrors the gates in context/foundation/test-plan.md ("Quality Gates") that fit a turn:
//   lint (full config, Prettier included) on changed files -> `npm test` -> `astro check`.
// `npm run build` is left to the commit gate and CI (too slow for every turn).
//
// Catches files rewritten through a shell command (`sed -i`, `cat > f`), which no per-edit hook receives.
// Exit 2 + stderr keeps the agent working; `stop_hook_active` (Claude Code) / `loop_count` (Cursor import)
// mean it was already sent back once, so it is allowed to finish and the commit gate catches the rest.

import { existsSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  COVERED,
  clip,
  fail,
  git,
  isSkipped,
  readPayload,
  registeredRoots,
  registryPath,
  run,
  samePath,
  toplevel,
} from "./lib.mjs";

const payload = readPayload();

if (payload.stop_hook_active === true || (Number(payload.loop_count ?? 0) || 0) !== 0) process.exit(0);

const cwd = typeof payload.cwd === "string" && payload.cwd !== "" ? payload.cwd : process.cwd();

// Checkouts to sweep: the session's (payload cwd follows EnterWorktree) plus every checkout the per-edit hook registered.
const roots = [];
for (const candidate of [toplevel(cwd), ...registeredRoots(payload.session_id)]) {
  if (candidate && existsSync(candidate) && !roots.some((r) => samePath(r, candidate))) roots.push(candidate);
}
if (roots.length === 0) {
  // Not silent: the user sees why nothing was checked.
  process.stdout.write(
    `${JSON.stringify({ systemMessage: `end-of-turn hook: no git checkout at ${cwd}, nothing checked.` })}\n`,
  );
  process.exit(0);
}

const started = Date.now();
const BUDGET_MS = 170_000; // the settings.json timeout is 180 s
const left = (cap) => Math.min(cap, BUDGET_MS - (Date.now() - started));

const skipped = [];
let report = "";

const split = (out) => (out ?? "").split("\0").filter((p) => p !== "");

for (const root of roots) {
  const changed = [
    ...new Set([
      ...split(git(["diff", "--name-only", "-z", "HEAD"], root)),
      ...split(git(["ls-files", "-o", "--exclude-standard", "-z"], root)),
    ]),
  ];
  if (changed.length === 0) continue; // a Q&A turn, or nothing left: nothing to check here

  const code = changed.filter((f) => COVERED.test(f) && !isSkipped(f) && existsSync(join(root, f)));
  const configChanged = changed.some((f) => ["package.json", "package-lock.json", "tsconfig.json"].includes(f));
  // The proof test of these hooks (~20 s) runs only when the hooks, their config or the test itself changed.
  const hooksTest = join(root, "scripts", "__tests__", "agent-hooks.test.mjs");
  const hooksChanged =
    existsSync(hooksTest) &&
    changed.some(
      (f) => f.startsWith(".claude/hooks/") || f === ".claude/settings.json" || f.startsWith("scripts/__tests__/"),
    );
  const appChanged = code.length > 0 || configChanged;
  if (!appChanged && !hooksChanged) continue;

  if (appChanged) {
    // 1. Lint: full config (Prettier is an ESLint rule here), changed files only.
    if (code.length > 0) {
      const eslint = join(root, "node_modules", "eslint", "bin", "eslint.js");
      if (!existsSync(eslint)) {
        report += `\nESLint is not installed in ${root} (run: npm install --include=dev); changed files were NOT linted.\n`;
      } else if (left(90_000) <= 0) {
        skipped.push(`lint (${root}): out of time budget`);
      } else {
        const result = run(process.execPath, [eslint, "--quiet", ...code], root, left(90_000));
        if (!result.ok) report += `\nESLint errors in changed files (${root}):\n${clip(result.out)}\n`;
      }
    }

    // 2. Unit tests: `npm test` is the repo's own gate and runs in about a second.
    if (left(60_000) <= 0) {
      skipped.push(`npm test (${root}): out of time budget`);
    } else {
      const result = run("npm test", [], root, left(60_000), true);
      if (!result.ok) report += `\n\`npm test\` fails (${root}):\n${clip(result.out, 80)}\n`;
    }

    // 3. Typecheck: `astro check`. .astro/types.d.ts is generated and gitignored, and sits in tsconfig.include.
    const astro = join(root, "node_modules", "astro", "bin", "astro.mjs");
    if (!existsSync(astro)) {
      report += `\nAstro is not installed in ${root} (run: npm install --include=dev); \`astro check\` did NOT run.\n`;
    } else if (left(90_000) <= 0) {
      skipped.push(`astro check (${root}): out of time budget`);
    } else {
      if (!existsSync(join(root, ".astro", "types.d.ts"))) run(process.execPath, [astro, "sync"], root, left(60_000));
      const result = run(process.execPath, [astro, "check"], root, left(90_000));
      if (!result.ok) report += `\n\`astro check\` fails (${root}):\n${clip(result.out)}\n`;
    }
  }

  // 4. Hook proof test, only when the hooks changed.
  if (hooksChanged) {
    if (left(90_000) <= 0) {
      skipped.push(`npm run test:hooks (${root}): out of time budget`);
    } else {
      const result = run("npm run test:hooks", [], root, left(90_000), true);
      if (!result.ok) report += `\n\`npm run test:hooks\` fails (${root}):\n${clip(result.out, 80)}\n`;
    }
  }
}

if (report !== "") {
  if (skipped.length > 0) report += `\nSkipped: ${skipped.join("; ")}\n`;
  fail(`Fix these before you finish (you get one retry):\n${report}`);
}

// Green: start the next turn with an empty registry.
const registry = registryPath(payload.session_id);
if (registry && existsSync(registry)) writeFileSync(registry, "");
if (skipped.length > 0) {
  process.stdout.write(
    `${JSON.stringify({ systemMessage: `end-of-turn hook passed, but skipped: ${skipped.join("; ")}` })}\n`,
  );
}
process.exit(0);
