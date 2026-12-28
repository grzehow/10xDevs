// Shared helpers for the Claude Code quality-gate hooks (lint-edited-file.mjs, end-of-turn.mjs).
//
// Signal channel (Claude Code): exit 2 + stderr is the only combination the agent sees from
// PostToolUse and Stop hooks. Exit 0 means "checked and clean" or "nothing to check".
// Plain Node on purpose: this machine has no `jq`, and the scripts must run under Git Bash and PowerShell alike.

import { spawnSync } from "node:child_process";
import { appendFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative, resolve } from "node:path";

/** Files ESLint covers in this repo (eslint.config.js: ts/tsx/js/jsx + .astro). */
export const COVERED = /\.(?:[cm]?[jt]sx?|astro)$/;

/** `.claude/` is managed by @przeprogramowani/10x-cli (content hashes) and ignored by ESLint. */
export const SKIPPED_PREFIXES = [".claude/"];

export function cleanEnv() {
  const env = { ...process.env, NO_COLOR: "1", FORCE_COLOR: "0" };
  delete env.NODE_ENV; // NODE_ENV=production in the agent shell breaks astro and omits devDependencies
  delete env.NODE_TEST_CONTEXT; // a nested `node --test` would otherwise report into its parent
  return env;
}

export function readPayload() {
  try {
    const parsed = JSON.parse(readFileSync(0, "utf8"));
    return parsed !== null && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

export function fail(message) {
  process.stderr.write(`${message.trimEnd()}\n`);
  process.exit(2);
}

/** Run a command without a shell (unless `shell` is set). Never throws; returns { ok, out }. */
export function run(command, args, cwd, timeoutMs, shell = false) {
  const result = spawnSync(command, args, {
    cwd,
    encoding: "utf8",
    env: cleanEnv(),
    input: "",
    timeout: timeoutMs,
    maxBuffer: 64 * 1024 * 1024,
    windowsHide: true,
    shell,
  });
  const out = `${result.stdout}${result.stderr}`.trim();
  if (result.error) {
    const why =
      "code" in result.error && result.error.code === "ETIMEDOUT"
        ? `timed out after ${String(Math.round(timeoutMs / 1000))}s`
        : result.error.message;
    return { ok: false, out: `${out}\n${why}`.trim() };
  }
  return { ok: result.status === 0, out };
}

/** stdout of a git command, or null when it fails. */
export function git(args, cwd) {
  const result = spawnSync("git", args, { cwd, encoding: "utf8", windowsHide: true, input: "" });
  if (result.error || result.status !== 0) return null;
  return result.stdout;
}

const norm = (p) => {
  const value = resolve(p).replaceAll("\\", "/").replace(/\/+$/, "");
  return process.platform === "win32" ? value.toLowerCase() : value;
};
export const samePath = (a, b) => norm(a) === norm(b);

export function toplevel(dir) {
  const out = git(["rev-parse", "--show-toplevel"], dir)?.trim();
  return out ? resolve(out) : null;
}

/** True when both directories belong to the same repository (any worktree of it). */
export function sameRepo(dirA, dirB) {
  const common = (dir) => git(["rev-parse", "--path-format=absolute", "--git-common-dir"], dir)?.trim();
  const a = common(dirA);
  const b = common(dirB);
  return Boolean(a) && Boolean(b) && samePath(a, b);
}

export const relPath = (root, file) => relative(root, file).replaceAll("\\", "/");
export const isSkipped = (rel) => SKIPPED_PREFIXES.some((p) => rel.startsWith(p));

const sanitize = (sid) => (typeof sid === "string" ? sid.replace(/[^A-Za-z0-9_-]/g, "") : "");

export function registryPath(sessionId) {
  const sid = sanitize(sessionId);
  return sid ? join(tmpdir(), "claude-hooks", `${sid}.roots`) : null;
}

/** Remember a checkout the per-edit hook touched, so the Stop hook sweeps it too. */
export function registerRoot(sessionId, root) {
  const file = registryPath(sessionId);
  if (!file) return;
  mkdirSync(join(tmpdir(), "claude-hooks"), { recursive: true });
  appendFileSync(file, `${root}\n`);
}

export function registeredRoots(sessionId) {
  const file = registryPath(sessionId);
  if (!file || !existsSync(file)) return [];
  return readFileSync(file, "utf8")
    .split(/\r?\n/)
    .filter((line) => line.trim() !== "");
}

/** Keep the message short enough for the agent to read: head of the output plus a note. */
export function clip(text, maxLines = 120) {
  const lines = text.split(/\r?\n/);
  if (lines.length <= maxLines) return text;
  return `${lines.slice(0, maxLines).join("\n")}\n... (${String(lines.length - maxLines)} more lines)`;
}
