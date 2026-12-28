# PII-free logging seam and Supabase error handling Implementation Plan

## Overview

Add a small structured logging module and a Supabase error classifier, then use them at the six call sites that today discard Supabase errors. Server-side failures (weights unreadable, auth service unreachable) stop looking like successful 200/302 responses and return 503, and every one leaves a log line with an error name, status and code but no personal data. A missing `SUPABASE_URL`/`SUPABASE_KEY` is logged once per isolate.

Source: `context/audits/observability/2026-12-28_sign-in-session-gate-csv-ranking-admin-weights.md` (findings S1–S5, R1–R3, W1–W3, P1; fix order in section 6). The audit is the research and framing for this plan.

## Current State Analysis

- No logger exists. The only app log is `src/pages/admin/weights.astro:44-45`, a hand-written `console.error` behind an `eslint-disable`, logging `error.code` only. For network failures postgrest-js sets `code: ''`, so the line is empty (`node_modules/@supabase/postgrest-js/src/PostgrestBuilder.ts:295-352`).
- Six Supabase calls; five drop the `{ error }` result:
  - `src/middleware.ts:14-16` reads only `data.user`.
  - `src/pages/api/auth/signin.ts:13-16` forwards `error.message` into a redirect.
  - `src/pages/api/auth/signout.ts:7` ignores the result.
  - `src/pages/dashboard.astro:18-22` and `src/pages/admin/weights.astro:57-58` collapse errors to `null`.
- `createClient()` returns `null` silently (`src/lib/supabase.ts:6-8`).
- `src/lib/upload.ts:19-23` swallows every exception from `loadWeights()` with a bare `catch {}`.
- The dashboard never sets a status, so "weights could not be loaded" is HTTP 200 (`dashboard.astro:24-27`).
- Astro already logs the stack of any uncaught exception and returns 500 (`astro/dist/core/routing/handler.js:76,102`), so throwing is the visible path and stays unchanged.

## Desired End State

When Supabase is unreachable or the weights cannot be read, the response is a 503 and the platform logs carry one structured line naming the event, route, error name, status and code. An anonymous request, an expired session or a wrong password produces no log line. Ranking, sign-in and weight editing behave as before when Supabase is healthy, and `npm test`, `npm run smoke` and the Playwright seed spec keep passing unchanged.

Verify by: unit tests on the logger, the classifier, the shared weights reader and the session resolver; a manual drill that points the app at an unreachable Supabase host and at a missing-secrets config (see Phase 3).

### Key Discoveries:

- `getUser()` returns auth errors instead of throwing; an unreachable server is an `AuthRetryableFetchError` with status 0 or 5xx (`@supabase/auth-js/src/lib/fetch.ts:81,90,97`; returned at `GoTrueClient.ts:3281`). A missing session is `AuthSessionMissingError` and must not be logged, or every anonymous request becomes a log line.
- With no session cookie `getUser()` never makes a network call (`GoTrueClient.ts:3262-3264`), so an outage is only observable for a request that carries a session cookie.
- The session cookie name is `sb-<first hostname label>-auth-token` (`@supabase/supabase-js/src/SupabaseClient.ts:333`), which matters for the manual outage drill.
- Test convention: `node:test` over `src/**/*.test.ts` with Node type stripping and relative imports ending in `.ts` (`src/lib/upload.test.ts:1-5`). A module that imports `astro:*` or uses the `@/` alias cannot be unit-tested, so new logic lives in `src/lib/` with relative imports and no Astro imports.
- `scripts/smoke.mjs` and the e2e suite expect HTTP 200 for a rejected CSV and a 302 to `/auth/signin` for an anonymous `/dashboard`. Both stay true under this plan.

## What We're NOT Doing

- No error-tracker SDK (Sentry etc.). Logs go to the platform via `console.error`.
- No status change for bad-CSV rejections: they stay HTTP 200 (decided in planning; they are user errors, and smoke and e2e expect 200).
- No reason code from `rankTickets` and no change to the `formData()` catch in `upload.ts` (audit R4, belongs to roadmap item S-03). Only the `loadWeights()` catch is bound.
- No upload size, row-count or timing logging (audit R5); it needs PRD-owner sign-off on upload-related logs.
- No 503 for the sign-in form POST (`/api/auth/signin`): it stays a redirect to `/auth/signin` with a fixed Polish message, because a form post answered with a bare 503 page would be a worse experience.
- No new user-facing message for an account with a missing role (audit S2): the rejection is only logged.
- No change to the null-client behaviour (still "auth disabled" with the banner); it is only logged.
- No client-side error reporting (audit S6), no release or environment tagging, no alert rules (dashboard settings).
- Never logged anywhere: emails, passwords, ticket ids, file contents, weight values, `error.message` of Postgres errors (it can echo row values).

## Implementation Approach

Build the seam first, then convert call sites in two groups: the weights read path (shared by the ranking and admin pages), then the auth path. All new logic sits in `src/lib/` as pure, Astro-free modules so it is unit-testable; pages and middleware become thin callers. Decisions from planning: a 503 plus a Polish "service unavailable" response from the middleware when the auth server is unreachable; 503 only for server-side faults; null client logged once per isolate.

## Phase 1: Logging seam and error classification

### Overview

Create the logger, the Supabase error classifier and the once-per-isolate null-client log. Nothing else changes behaviour yet.

### Changes Required:

#### 1. Structured logger

**File**: `src/lib/log.ts` (new), `src/lib/log.test.ts` (new)

**Intent**: One place that writes failure lines to the platform logs, so call sites stop hand-writing `console.error` and no caller can add free-form text by accident.

**Contract**: `logError(event, fields?, cause?)` and `logWarn(event, fields?, cause?)`. `event` is a dotted name (`weights.load_failed`). `fields` is a typed whitelist: `route`, `reason`, `role`, `userId`, `rows`, `status`, `code`, `name` (all strings or numbers). `cause` is described by `describeError(cause)`: a Supabase or Postgrest error object becomes `{ name, status, code }` and includes `message` only when `code` is empty or absent (network failures such as `TypeError: fetch failed`); a thrown `Error` becomes `{ name, message, stack }`; anything else becomes `{ name: typeof }`. Output is a single `console.error` / `console.warn` call with one plain object argument (`{ event, ...fields, error }`) so the platform indexes the fields. The only `eslint-disable no-console` in the repo lives in this file. Tests capture `console.error` with `mock.method` and assert: whitelist only, `message` omitted for a coded Postgres error, included for a network error, stack kept for a thrown `Error`.

#### 2. Supabase error classifier

**File**: `src/lib/supabase-errors.ts` (new), `src/lib/supabase-errors.test.ts` (new)

**Intent**: Separate "the auth or database service is unreachable" from "this user is not signed in", which the audit showed are conflated everywhere.

**Contract**: `isUnavailable(error)` is true when `name === "AuthRetryableFetchError"`, or `status` is `0` or `>= 500`, or (Postgrest) `code === ""` with a message starting `TypeError`/`FetchError`/`AbortError`. `isSessionMissing(error)` is true for `name === "AuthSessionMissingError"`. Both take `unknown` and never throw. Tests cover: retryable error with status 0, 503, `AuthSessionMissingError`, `AuthApiError` 401/400 (not unavailable), a Postgres error with code `42501`, a network Postgrest error, `null`/`undefined`.

#### 3. Null-client log

**File**: `src/lib/supabase.ts`

**Intent**: Make a deploy without secrets visible to a responder, without flooding logs.

**Contract**: In the `!SUPABASE_URL || !SUPABASE_KEY` branch call `logError("supabase.client_unavailable", { reason })` once per isolate, guarded by a module-level boolean. `reason` names which variable is missing (`"missing SUPABASE_URL"`, `"missing SUPABASE_KEY"`, `"missing both"`), never a value. Still returns `null`. Not unit-tested directly (it imports `astro:env/server`); covered by the manual step.

### Success Criteria:

#### Automated Verification:

- Types and lint pass: `npx astro sync && npm run lint`
- Unit tests pass, including the new `log.test.ts` and `supabase-errors.test.ts`: `npm test`
- Astro type check passes: `npx astro check`

#### Manual Verification:

- With `SUPABASE_URL` removed from `.dev.vars` and `npm run dev` running, the first request prints exactly one `supabase.client_unavailable` line and a second request prints none.

**Implementation Note**: After completing this phase and all automated verification passes, pause here for manual confirmation from the human that the manual testing was successful before proceeding to the next phase.

---

## Phase 2: Weights read path

### Overview

Replace the two copies of "select weights, collapse errors to null" with one logging reader, return 503 when weights cannot be loaded, fix the admin save log and bind the `upload.ts` catch.

### Changes Required:

#### 1. Shared weights reader

**File**: `src/lib/weights-load.ts` (new), `src/lib/weights-load.test.ts` (new)

**Intent**: One implementation of "read the six weights", used by both pages, that says why it failed instead of returning a bare `null`.

**Contract**: `readWeights(supabase, route): Promise<Weights | null>` where `supabase` is a minimal structural type (`{ from(table): { select(cols): PromiseLike<{ data, error }> } }`) or `null`. Returns `parseWeights(data)` on success. On `error` it calls `logError("weights.load_failed", { route }, error)`. When the query succeeds but `parseWeights` returns `null` it calls `logError("weights.invalid_rows", { route, rows: data.length })`. A `null` client returns `null` without logging (already logged by `createClient`). Tests use stub clients for: success, query error with code, network error, wrong row count, non-numeric value, null client, and assert the logged fields.

#### 2. Dashboard

**File**: `src/pages/dashboard.astro`

**Intent**: Use the shared reader and make the failure a real server error.

**Contract**: `loadWeights()` (lines 18-22) delegates to `readWeights(supabase, "/dashboard")`. After `outcome` is computed, when `failed === "weights"` set `Astro.response.status = 503`; `failed === "file"` stays 200.

#### 3. Upload catch

**File**: `src/lib/upload.ts`, `src/lib/upload.test.ts`

**Intent**: A thrown exception from the weights loader must keep its cause.

**Contract**: The catch at lines 21-23 binds the error and calls `logError("upload.weights_load_threw", { route: "/dashboard" }, error)`, then still returns `{ ok: false, error: "weights" }`. The `formData()` catch at lines 12-14 is left alone (S-03). New test: a loader that rejects yields `{ ok: false, error: "weights" }` and one logged event carrying the error's name and stack.

#### 4. Admin weights page

**File**: `src/pages/admin/weights.astro`

**Intent**: Same reader for the GET, a 503 on failure, and a save log that survives network errors.

**Contract**: The GET load (lines 57-66) uses `readWeights(supabase, "/admin/weights")`; on failure it keeps `LOAD_ERROR` and sets `Astro.response.status = 503`. The save failure branch (lines 43-46) is replaced by `logError("weights.save_failed", { route: "/admin/weights", role: Astro.locals.role ?? undefined }, result?.error ?? new Error("no client"))`, keeps status 500, and drops the `eslint-disable`. The `.catch(() => new FormData())` at line 29 is unchanged (audit W4 stays low). Never logs submitted values.

### Success Criteria:

#### Automated Verification:

- Lint passes: `npm run lint`
- Unit tests pass, including `weights-load.test.ts` and the new `upload.test.ts` case: `npm test`
- Astro check and production build pass: `npx astro check && npm run build`

#### Manual Verification:

- Normal flow unchanged: signed in as operator, uploading a valid CSV renders the ranked list with HTTP 200, and a bad CSV shows the file error with HTTP 200.
- Temporarily change the table name in `readWeights`' caller to a nonexistent one (not committed): `/dashboard` upload returns 503 with the weights message, and exactly one `weights.load_failed` line with a PostgREST `code` appears; `/admin/weights` returns 503 with the load banner.
- `npm run smoke` passes against the cloud Supabase project with unchanged expectations.

**Implementation Note**: After completing this phase and all automated verification passes, pause here for manual confirmation from the human that the manual testing was successful before proceeding to the next phase.

---

## Phase 3: Auth path

### Overview

Handle the `getUser()` error in the middleware, add the 503 response, log rejected roles, fix sign-in and sign-out, and record the logging rule for future agents.

### Changes Required:

#### 1. Session resolver

**File**: `src/lib/session.ts` (new), `src/lib/session.test.ts` (new)

**Intent**: Move the middleware's "who is this" logic into a testable function that distinguishes outage, rejection and anonymity.

**Contract**: `resolveSession(supabase)` returns `{ status: "ok", user, role } | { status: "anonymous" } | { status: "unavailable" } | { status: "role-rejected" }`. Calls `supabase.auth.getUser()` and inspects `error`: `isSessionMissing` or a 4xx auth error (stale or invalid token) is `anonymous` with no log; `isUnavailable` logs `logError("auth.unavailable", {}, error)` and returns `unavailable`; a user whose `app_metadata.role` is not `operator`/`admin` logs `logWarn("auth.role_rejected", { userId: user.id, reason: <role value if a short string, else typeof> })` and returns `role-rejected`. A thrown exception is not caught (Astro logs it and returns 500). Tests cover each branch with stub clients, including that `anonymous` paths log nothing and that no email is logged.

#### 2. Unavailable response

**File**: `src/lib/service-unavailable.ts` (new), `src/lib/service-unavailable.test.ts` (new)

**Intent**: A minimal Polish 503 page that does not depend on Supabase, the layout or config status.

**Contract**: `serviceUnavailableResponse()` returns `new Response(<small HTML, Polish "Usługa logowania jest chwilowo niedostępna. Spróbuj ponownie za chwilę.">, { status: 503, headers: { "Content-Type": "text/html; charset=utf-8", "Retry-After": "30", "Cache-Control": "no-store" } })`. Test asserts status and headers.

#### 3. Middleware

**File**: `src/middleware.ts`

**Intent**: Stop turning an auth outage into a redirect to a login form that cannot work.

**Contract**: Replace lines 13-23 with a `resolveSession` call that fills `locals.user` / `locals.role` only for `ok`. When the status is `unavailable` and the path matches `PROTECTED_ROUTES` or `ADMIN_ROUTES`, return `serviceUnavailableResponse()`; for other paths continue (the log line is already written). All existing redirects for anonymous and non-admin users are unchanged, so `role-rejected` and `anonymous` still redirect to `/auth/signin`.

#### 4. Sign-in

**File**: `src/pages/api/auth/signin.ts`

**Intent**: Tell an auth outage apart from a wrong password, in both the logs and the UI.

**Contract**: After `signInWithPassword`, when `isUnavailable(error)` call `logError("auth.signin_unavailable", { route: "/api/auth/signin" }, error)` and redirect to `/auth/signin?error=<fixed Polish message "Usługa logowania jest chwilowo niedostępna. Spróbuj ponownie za chwilę.">`. Other errors (wrong credentials) keep today's behaviour exactly: redirect with `error.message`, no log (the PRD forbids a login audit). The null-client redirect (lines 10-11) is unchanged. Never logs the email.

#### 5. Sign-out

**File**: `src/pages/api/auth/signout.ts`

**Intent**: Record that server-side revocation failed, without changing the user's experience.

**Contract**: Capture `{ error }` from `signOut()`; when present and not session-missing, `logWarn("auth.signout_failed", { route: "/api/auth/signout" }, error)`. Still redirects to `/` (the library has already removed the local session, `GoTrueClient.ts:4093-4107`).

#### 6. Agent rule

**File**: `AGENTS.md`

**Intent**: Keep the next change from reintroducing discarded errors.

**Contract**: One bullet under "Conventions": report failures through `@/lib/log` and classify Supabase errors with `@/lib/supabase-errors`; never discard a Supabase `{ error }`; never log emails, ticket ids, file contents or weight values.

### Success Criteria:

#### Automated Verification:

- Lint passes: `npm run lint`
- Unit tests pass, including `session.test.ts` and `service-unavailable.test.ts`: `npm test`
- Astro check and production build pass: `npx astro check && npm run build`

#### Manual Verification:

- Anonymous request to `/dashboard` still redirects (302) to `/auth/signin` and prints no log line; a wrong-password sign-in still shows Supabase's message and prints no log line.
- Outage drill: sign in normally, then restart the dev server with `SUPABASE_URL` in `.dev.vars` changed to `http://<project-ref>.localhost:9` (same first hostname label, so the session cookie name still matches, connection refused). `/dashboard` and `/admin/weights` return the Polish 503 page with one `auth.unavailable` log line; `/` still renders; submitting the sign-in form shows the fixed Polish unavailable message and one `auth.signin_unavailable` line. Restore `.dev.vars` afterwards.
- Signing out still lands on `/` and `/dashboard` redirects afterwards.
- Playwright seed spec still passes: `npx playwright test`.

**Implementation Note**: After completing this phase and all automated verification passes, pause here for manual confirmation from the human that the manual testing was successful.

---

## Testing Strategy

### Unit Tests:

- `log.ts`: field whitelist, `describeError` for Postgres, network and thrown errors, no message for coded Postgres errors.
- `supabase-errors.ts`: classification table above.
- `weights-load.ts`: success, query error, network error, wrong row count, non-numeric value, null client.
- `session.ts`: ok, anonymous (session missing, 401), unavailable, role rejected, nothing logged on the anonymous paths.
- `upload.ts`: rejecting loader keeps the cause.
- `service-unavailable.ts`: status and headers.

### Integration Tests:

- Existing `npm run smoke` and the Playwright seed spec must pass unchanged. There is no local Supabase (see memory note on Docker), so outage paths are not automated end to end.

### Manual Testing Steps:

1. Missing-secrets drill (Phase 1).
2. Failed weights query drill (Phase 2).
3. Unreachable auth server drill (Phase 3).

## Performance Considerations

`resolveSession` adds no calls; it only inspects the existing `getUser()` result. Logging happens only on failure paths, plus one line per isolate for a null client. The 503 branch short-circuits before rendering.

## Migration Notes

None: no schema, data or environment variable changes. Rollback is a code revert.

## References

- Audit: `context/audits/observability/2026-12-28_sign-in-session-gate-csv-ranking-admin-weights.md`
- Existing log call being replaced: `src/pages/admin/weights.astro:43-46`
- Stub-loader test pattern: `src/lib/upload.test.ts:10-34`
- Related roadmap item: S-03 `csv-error-messages` (reason codes, out of scope here)

## Progress

> Convention: `- [ ]` pending, `- [x]` done. Append ` — <commit sha>` when a step lands. Do not rename step titles. See `references/progress-format.md`.

### Phase 1: Logging seam and error classification

#### Automated

- [x] 1.1 Types and lint pass: `npx astro sync && npm run lint` — 6c8be4b
- [x] 1.2 Unit tests pass, including the new `log.test.ts` and `supabase-errors.test.ts`: `npm test` — 6c8be4b
- [x] 1.3 Astro type check passes: `npx astro check` — 6c8be4b

#### Manual

- [x] 1.4 With `SUPABASE_URL` removed from `.dev.vars` and `npm run dev` running, the first request prints exactly one `supabase.client_unavailable` line and a second request prints none — 6c8be4b

### Phase 2: Weights read path

#### Automated

- [x] 2.1 Lint passes: `npm run lint` — c13ecca
- [x] 2.2 Unit tests pass, including `weights-load.test.ts` and the new `upload.test.ts` case: `npm test` — c13ecca
- [x] 2.3 Astro check and production build pass: `npx astro check && npm run build` — c13ecca

#### Manual

- [x] 2.4 Normal flow unchanged: a valid CSV renders the ranked list with HTTP 200 and a bad CSV shows the file error with HTTP 200 — c13ecca
- [x] 2.5 With a temporarily wrong table name (not committed), `/dashboard` upload and `/admin/weights` return 503 with their messages and one `weights.load_failed` line with a PostgREST `code` is logged — c13ecca
- [x] 2.6 `npm run smoke` passes against the cloud Supabase project with unchanged expectations — c13ecca

### Phase 3: Auth path

#### Automated

- [x] 3.1 Lint passes: `npm run lint` — 519a301
- [x] 3.2 Unit tests pass, including `session.test.ts` and `service-unavailable.test.ts`: `npm test` — 519a301
- [x] 3.3 Astro check and production build pass: `npx astro check && npm run build` — 519a301

#### Manual

- [x] 3.4 Anonymous `/dashboard` still redirects (302) to `/auth/signin` with no log line, and a wrong-password sign-in still shows Supabase's message with no log line — 519a301
- [x] 3.5 Outage drill with `SUPABASE_URL` pointed at `http://<project-ref>.localhost:9`: protected routes return the Polish 503 with one `auth.unavailable` line, `/` still renders, and the sign-in form shows the fixed unavailable message with one `auth.signin_unavailable` line — 519a301
- [x] 3.6 Signing out still lands on `/` and `/dashboard` redirects afterwards — 519a301
- [x] 3.7 Playwright seed spec still passes: `npx playwright test` — 519a301
