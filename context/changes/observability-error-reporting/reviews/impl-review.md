<!-- IMPL-REVIEW-REPORT -->

# Implementation Review: PII-free logging seam and Supabase error handling

- **Plan**: context/changes/observability-error-reporting/plan.md
- **Scope**: Full plan (3 of 3 phases)
- **Reviewed phases**: 1, 2, 3
- **Date**: 2026-12-28
- **Verdict**: NEEDS ATTENTION
- **Findings**: 0 critical, 2 warnings, 5 observations

## Verdicts

| Dimension           | Verdict |
| ------------------- | ------- |
| Plan Adherence      | PASS    |
| Scope Discipline    | WARNING |
| Safety & Quality    | WARNING |
| Architecture        | PASS    |
| Pattern Consistency | WARNING |
| Success Criteria    | PASS    |

Evidence for Success Criteria: lint 0 errors (1 existing warning), 80 of 80 tests, `astro check` 0 errors, `npm run build` pass, all run on commit 64e5201. All 17 Progress rows are checked and carry SHAs; the manual rows (1.4, 2.4-2.6, 3.4-3.7) were confirmed by the user in conversation, including the outage drill, `npm run smoke` and the Playwright run.

## Findings

### F1 — Gateway-shaped PostgREST errors are logged as `{ name: "object" }`

- **Severity**: ⚠️ WARNING
- **Impact**: 🔎 MEDIUM — real tradeoff; pause to reason through it
- **Dimension**: Safety & Quality
- **Location**: src/lib/log.ts:36,59; src/lib/weights-load.ts:19-22; src/pages/admin/weights.astro (save branch)
- **Detail**: For a non-OK response whose body is not JSON (a proxy or gateway 5xx page), postgrest-js builds `error = { message: body }` and keeps the HTTP status only on the result object (node_modules/@supabase/postgrest-js/dist/index.mjs:524; verified). That object has no `details`, `code` or `status`, so `isSupabaseError` is false, it is not an `Error`, and `describeError` returns `{ name: "object" }`. In the paused or unreachable-project scenario that motivated this change, the weights path would log `weights.load_failed` with an error that says nothing. Auth is not affected: auth-js turns 5xx into `AuthRetryableFetchError` with a status.
- **Fix**: Have `readWeights` (and the admin save branch) also read `status` from the result and pass it to `logError`, and let `describeError` treat a plain object with a string `message` as a code-less Postgrest error.
  - Strength: Closes the exact blind spot the audit named as its most consequential case, using only fields already allowed in logs.
  - Tradeoff: `WeightsSource` and the save-branch typing grow by a `status` field, and the code-less path logs the message, so F4's cap should land with it.
  - Confidence: HIGH — the library behaviour is verified in source; a unit test with `{ message: "<html>…" }` and status 502 pins it.
  - Blind spot: Which exact body the Supabase paused-project gateway returns was not observed.
- **Decision**: FIXED via the proposed fix. `isSupabaseError` in log.ts now accepts a bare `{ message }` object, the message is capped at 200 characters (this also covers the length-cap half of F4), `readWeights` and the admin save log the result `status`, and three tests were added. Lint, 83 of 83 tests, `astro check` and the build pass. Not committed.

### F2 — Phase 1 commit bundled unrelated work

- **Severity**: ⚠️ WARNING
- **Impact**: 🔎 MEDIUM — real tradeoff; pause to reason through it
- **Dimension**: Scope Discipline
- **Location**: commit 6c8be4b (`.claude/hooks/*`, `.claude/settings.json`, `.claude/.10x-cli-manifest.json`, `.gitignore`, `package.json`, `scripts/__tests__/agent-hooks.test.mjs`, `stryker.config.json`, the audit report, AGENTS.md hooks and mutation-testing sections)
- **Detail**: None of this is in the plan. It was included deliberately ("Stage all", asked and answered during Phase 1) and the commit message says so. Two side effects are worth knowing: `.gitignore` now lists `.claude/.10x-cli-manifest.json`, `.stryker-tmp` and `reports/`, and per the AGENTS.md tripwire `.gitignore` is also the ESLint ignore file, so those paths are no longer linted; and the observability fix is not separable from that work in history.
- **Fix**: Leave the history as is (it is unpushed but the choice was explicit) and say in the PR description that p1 also carries the local hooks, stryker and `.gitignore` work.
  - Strength: No history rewrite on a feature branch with other in-progress work.
  - Tradeoff: A reviewer must read the p1 diff knowing it is mixed.
  - Confidence: HIGH — interactive rebase is not available in this environment and the user chose the bundle.
  - Blind spot: Whether `.stryker-tmp` and `reports/` should really be unlinted was not assessed.
- **Decision**: FIXED via the proposed fix (no code change). History left as is; the PR-description note is queued in `follow-ups/review-fixes.md`.

### F3 — 429 and 408 auth errors are silent

- **Severity**: ℹ️ OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Safety & Quality
- **Location**: src/lib/session.ts:27-30,50
- **Detail**: Every 4xx from `getUser()` is treated as a quietly signed-out visitor. A Supabase rate limit (429) or a 408 would redirect to the login page with no log, which is the original failure mode. No 429 case exists in session.test.ts, and the 499/500 boundary is not pinned.
- **Fix**: Exclude 408 and 429 from the silent 4xx branch so they reach `auth.unexpected_error`, and add the two tests.
- **Decision**: FIXED via the proposed fix. `session.ts` now excludes 408 and 429 from the silent 4xx branch (`TRANSIENT_CLIENT_STATUSES`), so they log `auth.unexpected_error` (warn) and still fail closed to anonymous. Three tests added to `session.test.ts` (400/499 stay silent, 429/408 warn, 500 is unavailable); 15 of 15 session tests pass. Not committed.

### F4 — Message logging is not bounded and its comment overstates the guarantee

- **Severity**: ℹ️ OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Safety & Quality
- **Location**: src/lib/log.ts:46-49
- **Detail**: `message` is logged whenever `code` is empty or missing, not only for network failures (for example a code-less `AuthError` whose message is a server-supplied body). It is not length-capped. No PII path was found, but the comment promises more than the code does.
- **Fix**: Cap the logged message at about 200 characters and reword the comment to describe the real condition.
- **Decision**: FIXED. The 200-character cap landed with F1; the comment in `describeError` now states the real condition (no error code: network failures and gateway or auth-server bodies). Not committed.

### F5 — Gate wiring in middleware, sign-in and sign-out has no unit tests

- **Severity**: ℹ️ OBSERVATION
- **Impact**: 🔎 MEDIUM — real tradeoff; pause to reason through it
- **Dimension**: Success Criteria
- **Location**: src/middleware.ts:18-45; src/pages/api/auth/signin.ts:19-22; src/pages/api/auth/signout.ts
- **Detail**: The fail-closed behaviour of the gate (503 vs redirect, admin vs operator, role-rejected) is covered only by the manual drill, because `astro:middleware` cannot be imported under `node --test`. `createClient`'s once-per-isolate flag is untested for the same reason. The plan accepted this ("manual drill"), but a regression in the gate branches would not fail CI.
- **Fix**: Extract a pure `decideGate(session, pathname)` returning `next | redirect(path) | unavailable` into `src/lib`, call it from the middleware, and unit-test every branch.
  - Strength: Puts the security-relevant decision table under test without needing a router stub.
  - Tradeoff: One more small module and a middleware refactor close to the auth path.
  - Confidence: MED — the shape is straightforward, but the refactor touches code that is now manually verified.
  - Blind spot: Behaviour of the extracted function against Astro's real redirect objects is not checked until the manual drill is repeated.
- **Decision**: FIXED via the proposed fix. New `src/lib/gate.ts` exports a pure `decideGate(session, { isProtected, isAdmin })` returning next, redirect(to) or unavailable. `src/middleware.ts` calls it and still owns `PROTECTED_ROUTES` and `ADMIN_ROUTES`, so AGENTS.md stays accurate. `src/lib/gate.test.ts` adds 8 tests (public, protected, admin, outage, role-rejected, no client, both flags). A break-check (loosened the `ok` check) turned 2 tests red and was restored. Lint 0 errors, 94 of 94 tests, `astro check` 0 errors, build pass. The sign-in and sign-out handlers are still untested (they need Astro's `APIRoute` context); the manual drill covered them. The middleware refactor needs the 3.5/3.6 manual drill repeated before release. Not committed.

### F6 — Small pattern and documentation inconsistencies

- **Severity**: ℹ️ OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Pattern Consistency
- **Location**: src/lib/session.ts:27; src/lib/upload.ts:23; src/lib/log.ts:3-6
- **Detail**: `isClientError` re-implements the `field()` helper that lives in supabase-errors.ts although AGENTS.md says to classify Supabase errors there; `upload.ts` hard-codes `route: "/dashboard"` inside a lib module; and the `LogFields` comment says free-form text is "deliberately not accepted" while every key accepts `string | number`, so the real guard is the review rule in AGENTS.md.
- **Fix**: Move `isClientError` into supabase-errors.ts with a test, pass the route into `rankUpload`'s catch (or log in the caller), and soften the `LogFields` comment.
- **Decision**: FIXED via the proposed fix. `isClientError` (with the 408/429 exclusion from F3) now lives in `supabase-errors.ts` with 3 tests; `session.ts` imports it. `upload.ts` no longer logs a hard-coded `route` (the event name identifies the flow). The `LogFields` comment now says the whitelist drops unlisted keys but the values are caller-supplied, so the AGENTS.md rule is the real guard. Lint 0 errors, 97 of 97 tests, `astro check` 0 errors. Not committed.

### F7 — One log line per request during an outage

- **Severity**: ℹ️ OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Safety & Quality
- **Location**: src/middleware.ts:20 with src/lib/session.ts:46,61
- **Detail**: `resolveSession` runs on every request that carries a session cookie, so an outage produces one `auth.unavailable` error line per request, and `auth.role_rejected` is logged per request rather than per user. This is acceptable and arguably a useful rate signal; alert thresholds will scale with traffic.
- **Fix**: No code change needed; set any alert on the rate of `auth.unavailable` with per-request volume in mind.
- **Decision**: FIXED via the proposed fix (no code change). The alerting note is queued in `follow-ups/review-fixes.md`.
