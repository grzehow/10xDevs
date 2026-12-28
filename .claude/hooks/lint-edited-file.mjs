// PostToolUse (Write|Edit): lint the one file the agent just edited, in that file's own checkout.
//
// - Reports only (no --fix): rewriting the file would make the agent's next Edit fail with "modified since read".
// - The Prettier rule is switched off here: scripts/format-edited-file.mjs formats the same file in parallel
//   (hooks of one matcher run concurrently), so a formatting verdict now would race it. The end-of-turn hook
//   lints with the full config, Prettier included.
// - Exit 2 + stderr is the only signal Claude sees. A missing/absent path means "nothing to check" (exit 0);
//   a missing linter is a failure, never a pass.

import { existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { COVERED, clip, fail, isSkipped, readPayload, registerRoot, relPath, run, sameRepo, toplevel } from "./lib.mjs";

const payload = readPayload();
const cwd = typeof payload.cwd === "string" && payload.cwd !== "" ? payload.cwd : process.cwd();
const input = payload.tool_input !== null && typeof payload.tool_input === "object" ? payload.tool_input : {};
const raw = input.file_path ?? input.notebook_path;
if (typeof raw !== "string" || raw.trim() === "") process.exit(0);

const file = resolve(cwd, raw); // a relative path resolves against the payload cwd, not this process
if (!COVERED.test(file) || !existsSync(file)) process.exit(0);

// Checkout of the edited file, not $CLAUDE_PROJECT_DIR (stale after EnterWorktree, wrong for a sibling worktree).
// Files of other repositories (~/.claude, other projects) are skipped; any worktree of this repository is checked.
const root = toplevel(dirname(file));
if (!root || !sameRepo(root, cwd)) process.exit(0);

const rel = relPath(root, file);
if (isSkipped(rel)) process.exit(0);

registerRoot(payload.session_id, root);

const eslint = join(root, "node_modules", "eslint", "bin", "eslint.js");
if (!existsSync(eslint)) {
  fail(
    `lint-edited-file hook: ESLint is not installed in ${root} (run: npm install --include=dev). ${rel} was NOT checked.`,
  );
}

const result = run(process.execPath, [eslint, "--quiet", "--rule", "prettier/prettier: off", rel], root, 80_000);
if (!result.ok) {
  fail(`ESLint reported errors in ${rel}:\n${clip(result.out)}`);
}
process.exit(0);
