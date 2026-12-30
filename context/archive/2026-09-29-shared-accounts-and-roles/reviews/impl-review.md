<!-- IMPL-REVIEW-REPORT -->

# Implementation Review: Shared Accounts and Roles

- **Plan**: context/changes/shared-accounts-and-roles/plan.md
- **Scope**: Full plan
- **Reviewed phases**: 1, 2, 3
- **Date**: 2026-12-30
- **Verdict**: NEEDS ATTENTION
- **Findings**: 0 critical 4 warnings 5 observations

## Verdicts

| Dimension           | Verdict |
| ------------------- | ------- |
| Plan Adherence      | PASS    |
| Scope Discipline    | PASS    |
| Safety & Quality    | WARNING |
| Architecture        | PASS    |
| Pattern Consistency | PASS    |
| Success Criteria    | WARNING |

The change was judged as merged (d60a4a2); safety was checked on the current code. Run on master at 5c4b9ed: `astro sync`, `lint` (0 errors), `npm test` (125 passed), `astro check`, `build`, signup-reference grep (none in `src`). The cloud project reports signup disabled and anonymous sign-ins off. CI `smoke` passes on 5c4b9ed. `supabase db reset` and local smoke were not run.

## Findings

### F1 — The app is configured with a Supabase secret key, not the anon key

- **Severity**: ⚠️ WARNING
- **Impact**: 🔎 MEDIUM — real tradeoff; pause to reason through it
- **Dimension**: Safety & Quality
- **Location**: `.env`, `.dev.vars` (`SUPABASE_KEY`); used at src/lib/supabase.ts:22
- **Detail**: Both local files hold a secret key; README.md:125 says to use the anon key. A secret key bypasses RLS on any request without a user session, so RLS is no backstop there. No exploitable path was found: pages that query data are behind the gate. context/deployment/deploy-plan.md says the Worker secret was uploaded from `.env`, so production probably uses it too (not verified).
- **Fix**: Put the publishable (anon) key in `.env`, `.dev.vars` and the Worker secret, check that sign-in and ranking work, then rotate the secret key.
  - Strength: Restores RLS as the second line of defence; no code change.
  - Tradeoff: Manual dashboard steps, and the Worker secret change deploys at once.
  - Confidence: HIGH — the app only needs the signed-in user's own permissions.
  - Blind spot: The production secret's value cannot be read.
- **Decision**: FIXED (local keys verified; Worker secret switched and old key deleted, as reported by the user)

### F2 — Signing out signs out everyone on the shared account

- **Severity**: ⚠️ WARNING
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Safety & Quality
- **Location**: src/pages/api/auth/signout.ts:9
- **Detail**: `signOut()` defaults to global scope. One operator signing out ends every colleague's session, possibly mid-incident.
- **Fix**: Use `signOut({ scope: "local" })`.
- **Decision**: FIXED

### F3 — The sign-in page shows any text from the URL as an error

- **Severity**: ⚠️ WARNING
- **Impact**: 🔎 MEDIUM — real tradeoff; pause to reason through it
- **Dimension**: Safety & Quality
- **Location**: src/pages/auth/signin.astro:5, src/pages/api/auth/signin.ts
- **Detail**: A crafted `?error=` link puts an attacker's message in the app's own error box (escaped, so not XSS). The API route also passes Supabase's English message to a Polish UI.
- **Fix**: Redirect with a fixed error code, map known codes to Polish copy, ignore the rest.
  - Strength: Closes the injection and fixes the English copy together.
  - Tradeoff: The smoke step expecting `?error=` and the message mapping need a check.
  - Confidence: HIGH — the upload errors already work this way.
  - Blind spot: None significant.
- **Decision**: FIXED

### F4 — Session cookies are script-readable, not `Secure`, and last 400 days

- **Severity**: ⚠️ WARNING
- **Impact**: 🔎 MEDIUM — real tradeoff; pause to reason through it
- **Dimension**: Safety & Quality
- **Location**: src/lib/supabase.ts:22-33
- **Detail**: The `@supabase/ssr` defaults (`httpOnly: false`, no `secure`, 400-day `maxAge`) pass through. An injected script or a shared workstation yields a long-lived shared-account session. No browser code needs to read the cookies.
- **Fix**: Set `httpOnly: true`, `secure` in production and a shorter `maxAge` when writing cookies.
  - Strength: A few lines in one place.
  - Tradeoff: A shorter lifetime means signing in more often; `secure` must not break local http and smoke.
  - Confidence: MEDIUM — the lifetime is a product choice.
  - Blind spot: Cookie removal with overridden options is untested.
- **Decision**: FIXED (12-hour lifetime)

### F5 — Nothing guards the public dev passwords against reaching the cloud

- **Severity**: 👁 OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Safety & Quality
- **Location**: supabase/seed.sql, README.md
- **Detail**: The repository is public and so are the seed passwords. `supabase db reset --linked` or `db push --include-seed` would create those accounts in the cloud project. Cloud accounts were created with generated passwords (change.md).
- **Fix**: Add a README warning against both commands.
- **Decision**: FIXED

### F6 — App does not throttle sign-in attempts

- **Severity**: 👁 OBSERVATION
- **Impact**: 🔎 MEDIUM — real tradeoff; pause to reason through it
- **Dimension**: Safety & Quality
- **Location**: src/pages/api/auth/signin.ts
- **Detail**: A flood of bad passwords could use up Supabase's sign-in limit, which Worker traffic may share. How cloud Supabase counts client IPs here is unverified.
- **Fix**: Add a Cloudflare rate-limit rule on `/api/auth/signin`.
- **Decision**: ACCEPTED (rate limiting stays out of the app; can be added in Cloudflare later)

### F7 — Two Progress rows are ticked for checks that could not run as written

- **Severity**: 👁 OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Success Criteria
- **Location**: plan.md Progress 1.1 and 3.3
- **Detail**: Both need `supabase db reset`, and there is no Docker on this machine. change.md says 1.1 was replaced; it says nothing about 3.3. CI `smoke` applies the seed on a fresh stack, which covers the intent.
- **Fix**: Add a note to change.md that CI covers 1.1 and 3.3.
- **Decision**: FIXED

### F8 — Stale or risky documentation

- **Severity**: 👁 OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Pattern Consistency
- **Location**: README.md, context/deployment/deploy-plan.md
- **Detail**: The cloud smoke command lacks `SMOKE_ADMIN_EMAIL` / `SMOKE_ADMIN_PASSWORD`; the routes section omits `/admin/*`; README refers to a missing `CLAUDE.md`; deploy-plan.md still describes signup, and it commits an account email and Cloudflare account ID to a public repository.
- **Fix**: Update README and deploy-plan.md, and remove the two identifiers (they stay in git history).
- **Decision**: FIXED

### F9 — Small sign-in gaps

- **Severity**: 👁 OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Safety & Quality
- **Location**: src/pages/api/auth/signin.ts, src/components/auth/PasswordToggle.tsx:14, src/components/auth/SubmitButton.tsx:12
- **Detail**: A non-form POST makes `formData()` throw (500); the password toggle labels are English; the pending state never shows because the form posts natively.
- **Fix**: Catch the `formData()` error, translate the labels, drive the pending state from the submit event.
- **Decision**: FIXED
