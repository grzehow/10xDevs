# PII-free logging seam and Supabase error handling — Plan Brief

> Full plan: `context/changes/observability-error-reporting/plan.md`
> Source audit: `context/audits/observability/2026-12-28_sign-in-session-gate-csv-ranking-admin-weights.md`

## What & Why

Add a small structured logger and a Supabase error classifier, and use them where the app currently discards Supabase errors. Today a Supabase outage looks like "not signed in" (302 to the login page) or like a successful request (HTTP 200 with a "could not load weights" message), and nothing is logged. After this change those cases return 503 and leave one log line that says what failed.

## Starting Point

There is no logger. One call site logs (`weights.astro:44-45`, error code only, empty for network failures). Five of six Supabase calls drop the error. `createClient()` returns `null` silently when secrets are missing. Uncaught exceptions are already logged by Astro, so throwing is the visible path and stays as is.

## Desired End State

When Supabase is unreachable or weights cannot be read, the response is a 503 and the platform logs show the event, route, error name, status and code. Anonymous users, expired sessions and wrong passwords log nothing. A deploy with missing secrets logs once per cold start. Normal ranking, sign-in and weight editing behave exactly as before.

## Key Decisions Made

| Decision | Choice | Why (1 sentence) | Source |
|---|---|---|---|
| Middleware when Supabase is unreachable | Log, then return a Polish 503 page on `/dashboard` and `/admin` | Operators stop being bounced to a login form that cannot work, and status metrics show the outage | Plan |
| Which statuses change | 503 for weights-load failures only; bad CSV stays 200 | Fixes the monitoring blind spot without touching user-error behaviour, smoke or e2e | Plan |
| Null Supabase client | Log once per isolate, no behaviour change | One line per cold start instead of one per request | Plan |
| What gets logged | Error name, status, code, route, role, user uuid; message only for network errors | Keeps the PRD's no-PII and no-login-audit rules; Postgres messages can echo row values | Audit |
| Where logic lives | Pure modules in `src/lib/` with relative imports | `node:test` cannot import `astro:*` or the `@/` alias | Plan |
| Sign-in outage | Fixed Polish message in the existing redirect, no 503 | A form POST answered with a bare 503 page is worse than the banner | Plan |

## Scope

**In scope:** logger, error classifier, null-client log, shared weights reader, 503 on dashboard and admin weights load failures, admin save log, bound `upload.ts` weights catch, middleware outage 503 and role-rejected log, sign-in outage message, sign-out failure log, one `AGENTS.md` rule.

**Out of scope:** an error-tracker SDK; status changes for bad CSVs; reason codes from `rankTickets` and the `formData()` catch (S-03); upload size or timing logs (needs PRD owner sign-off); a user message for missing-role accounts; client-side reporting; alert rules and release tagging.

## Architecture / Approach

New Astro-free modules in `src/lib/`: `log.ts`, `supabase-errors.ts`, `weights-load.ts`, `session.ts`, `service-unavailable.ts`. Pages and middleware become thin callers. Failure lines are single objects passed to `console.error`/`console.warn` so the platform indexes the fields. A typed field whitelist keeps free text and personal data out.

## Phases at a Glance

| Phase | What it delivers | Key risk |
|---|---|---|
| 1. Logging seam and classification | `log.ts`, `supabase-errors.ts`, null-client log, unit tests | Classifier misjudging an error as "unavailable" and creating noise |
| 2. Weights read path | Shared `readWeights`, 503 on dashboard and admin load, admin save log, bound `upload.ts` catch | Changing status codes must not break smoke or e2e (bad CSV stays 200) |
| 3. Auth path | `resolveSession`, middleware 503, role-rejected log, sign-in and sign-out fixes, `AGENTS.md` rule | Middleware sits on every request; a wrong branch could lock users out |

**Prerequisites:** access to the cloud Supabase project for `npm run smoke` and the manual drills (no local Supabase or Docker).
**Estimated effort:** about 2 sessions across 3 phases.

## Open Risks & Assumptions

- The outage drill relies on the session cookie name depending only on the first hostname label of `SUPABASE_URL` (`SupabaseClient.ts:333`), so `http://<ref>.localhost:9` keeps it valid. If that does not hold locally, the drill needs another way to break the connection.
- Whether anyone alerts on these log lines lives in the Cloudflare dashboard and is not verified by this change.
- The 4xx-means-anonymous rule assumes expired or invalid tokens come back as `AuthApiError` 4xx; the unit tests encode that, but real behaviour is only checked by the manual steps.

## Success Criteria (Summary)

- A Supabase outage or unreadable weights returns 503 with one informative log line, instead of a 200 or a login redirect.
- Anonymous visits, wrong passwords and bad CSVs behave and log exactly as before.
- `npm test`, `npm run smoke` and the Playwright seed spec pass unchanged.
