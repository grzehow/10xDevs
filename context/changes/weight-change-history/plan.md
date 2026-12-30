# Weight Change History Implementation Plan

## Overview

Add `/admin/history`, an admin-only, read-only page listing the newest weight saves: what changed, when, and from which account (roadmap S-05, PRD US-03 and FR-010). The data already exists, so there is no database migration.

## Current State Analysis

- `public.scoring_weight_changes` holds `id, key, old_value, new_value, account, changed_at`, one row per changed weight, written only by a trigger. SELECT is admin-only by RLS (`supabase/migrations/20261005120000_weights_admin.sql:14-59`).
- `account` is the JWT role (`admin`), or a database role such as `postgres` for edits made outside the app (`:47`).
- Every `/admin/*` route is already admin-only (`src/middleware.ts:8`, `src/lib/gate.ts:19-28`).
- `src/lib/weights-load.ts` is the loader pattern: a narrow client interface, `null` on failure, `logError` with safe fields.
- `src/pages/admin/weights.astro` is the page pattern. The weight labels (`:13-20`) and the number format (`:22`) live inside it.
- `src/` has no date formatting yet.
- Playwright is set up for local runs only (`playwright.config.ts`, `context/foundation/test-stack.md`), with a single sign-in account.

## Desired End State

An administrator opens the history from the weights screen and sees one entry per save, newest first, with the date and time in Polish local time, the account, and each changed weight as `old → new`. The operator and signed-out visitors cannot open the page. Unit tests, smoke and one Playwright spec cover it.

### Key Discoveries:

- One save is one UPDATE inside `update_scoring_weights()`, so its rows share `changed_at`. Grouping by `changed_at` + `account` needs no schema change.
- PostgREST caps a response at 1000 rows (`supabase/config.toml:18`). The loader asks for 306 rows, which is at least 51 saves of up to six weights each.
- The Workers runtime runs in UTC, so date formatting must pass `timeZone: "Europe/Warsaw"`.
- `.dev.vars` points to the cloud Supabase project, so local Playwright runs write to live data.

## What We're NOT Doing

- No migration, index or change to RLS, grants or the trigger.
- No paging, filtering, search or export. Saves older than the newest 50 are visible only in the database.
- No reason field, undo or restore of old weights, and no rebuilding of old rankings.
- No hiding or marking of rows created by smoke or Playwright runs.
- No Playwright job in CI.
- No history section on the weights page itself.

## Implementation Approach

Keep the logic (loading, grouping, account label, time format) in a pure module under `src/lib/` so `node:test` covers it, and keep the page thin. Then add the page and smoke steps, then the browser spec.

## Phase 1: History data

### Overview

A tested module that turns history rows into the entries the page renders.

### Changes Required:

#### 1. Shared weight labels

**File**: `src/lib/weight-labels.ts` (new), `src/pages/admin/weights.astro`

**Intent**: Move the six Polish weight labels out of the page so both screens use the same names.

**Contract**: Export `WEIGHT_LABELS: Record<WeightKey, string>` with the current strings unchanged. The weights page imports it.

#### 2. History loader

**File**: `src/lib/weight-history.ts` (new)

**Intent**: Read the newest history rows, group them into saves, and provide the account label and time format.

**Contract**:

- `readWeightHistory(supabase | null, route)` returns `{ saves, hasOlder } | null`.
- Query `scoring_weight_changes`, order by `changed_at` descending then `id` descending, limit 306.
- A save is the rows sharing `changed_at` and `account`. Its changes follow `WEIGHT_KEYS` order.
- `saves` holds at most 50 entries, newest first. `hasOlder` is true when a 51st exists.
- A query error logs `weights.history_load_failed` with `{ route, status }`. An unknown key, a non-numeric value or an unparseable `changed_at` logs `weights.history_invalid_rows` with `{ route, rows }` and returns `null`. A `null` client is silent.
- Account label: `admin` gives "Konto administracyjne", any other value gives "Zmiana bezpośrednio w bazie".
- Time format: `pl-PL`, `Europe/Warsaw`, two-digit day and month, four-digit year, hours, minutes and seconds.
- Imports are relative with the `.ts` extension, as in `weights-load.ts`.

#### 3. Unit tests

**File**: `src/lib/weight-history.test.ts` (new)

**Intent**: Pin the grouping, the 50-save boundary, the labels, the time zone and the failure logging.

**Contract**: Follow `weights-load.test.ts` (hand-written stub, captured `console.error`). Cover: no rows; three rows of one save become one entry; two saves stay apart and ordered; exactly 50 saves (`hasOlder` false) and 51 (`hasOlder` true); `admin` and `postgres` labels; one winter and one summer timestamp; query error; invalid row without values in the log; `null` client.

### Success Criteria:

#### Automated Verification:

- Unit tests pass, including the new history tests: `npm test`
- Type check passes: `npx astro sync && npx astro check`
- Lint passes: `npm run lint`

---

## Phase 2: History screen

### Overview

The page, the navigation to it and the smoke coverage.

### Changes Required:

#### 1. History page

**File**: `src/pages/admin/history.astro` (new)

**Intent**: Render the saves in the same visual style as the weights page.

**Contract**:

- Heading "Historia zmian wag".
- One list item per save with `data-save` and `data-account` (`admin` or `direct`), showing the time in a `<time datetime>` element and the account label.
- One nested item per change with `data-weight`, `data-old` and `data-new` (plain numbers with a dot), showing the label and `old → new` in `pl-PL` with at most two decimals and no grouping.
- Empty history: "Brak zmian wag."
- `hasOlder`: "Pokazano 50 ostatnich zapisów. Starsze są tylko w bazie."
- Load failure: status 503 and a `role="alert"` message "Nie udało się wczytać historii zmian wag. Spróbuj ponownie za chwilę."
- Links back to `/admin/weights` and `/dashboard`.
- No change to `src/middleware.ts`.

#### 2. Link from the weights screen

**File**: `src/pages/admin/weights.astro`

**Intent**: Give the admin a way to reach the history.

**Contract**: A link "Historia zmian" to `/admin/history`, visible whether or not the weights loaded.

#### 3. Smoke steps

**File**: `scripts/smoke.mjs`

**Intent**: Prove that a save shows up in the history on the real runtime and that others are kept out.

**Contract**:

- Anonymous GET `/admin/history` gives 302 to `/auth/signin`.
- Operator GET gives 302 to `/dashboard`.
- After the restore step and before admin signout, admin GET gives 200. The first `data-save` entry has `data-account="admin"`, and for every weight whose original differs from the value smoke sets (`major` 12, `customer` 4, `service` 2) it holds a change whose `data-new` equals the original.
- If all three originals already equal those values, no rows are written, so only the 200 is asserted.
- Never assert the number of entries, because history accumulates across runs.

### Success Criteria:

#### Automated Verification:

- Full check passes: `npx astro sync && npm run lint && npm test && npx astro check && npm run build`

#### Manual Verification:

- CI `smoke` job passes on the pull request
- Admin saves three weights and sees one new entry with three `old → new` lines and the correct Polish local time
- The history link works from the weights screen, and both back links work

**Implementation Note**: After the automated checks pass, pause for manual confirmation before Phase 3.

---

## Phase 3: Browser test

### Overview

One Playwright spec for the admin flow and the operator denial.

### Changes Required:

#### 1. Admin credentials

**File**: `tests/e2e/helpers.ts`, `.env.example`, `context/foundation/test-stack.md`

**Intent**: Let a spec sign in as the admin without changing the shared operator session.

**Contract**: New variables `E2E_ADMIN_USERNAME` and `E2E_ADMIN_PASSWORD` in `.env`. The sign-in helper accepts credentials and keeps the current account as its default. A missing admin variable fails with a message naming it. `E2E_USERNAME` must be the operator account. The developer adds the real values to `.env`.

#### 2. History spec

**File**: `tests/e2e/weight-history.spec.ts` (new)

**Intent**: Save a weight in the browser, see the new entry, restore the value, and check the operator is turned away.

**Contract**:

- Admin test: empty storage state, sign in as admin, read the current `service` multiplier, save it plus 1 (minus 1 if adding would exceed 1000), follow "Historia zmian", and expect the newest entry to show the service label with `old → new` and "Konto administracyjne".
- Restore the original value in a `finally` block or an `afterEach` hook, so a failed assertion still restores it. Do not sign out.
- Operator test: with the saved session, visiting `/admin/history` ends on `/dashboard`.
- Role and label locators, following `seed.spec.ts`.

### Success Criteria:

#### Automated Verification:

- New spec passes: `npx playwright test tests/e2e/weight-history.spec.ts`
- Whole suite passes: `npx playwright test`
- Lint passes: `npm run lint`

#### Manual Verification:

- After the run, the weights screen shows the same values as before it

---

## Testing Strategy

### Unit Tests:

- Grouping, ordering, the 50/51 boundary, account labels, time zone, failure logging.

### Integration Tests:

- Smoke: save, then history, on the built app. Operator and anonymous redirects.
- Existing pgTAP tests already cover the history table's RLS and trigger.
- Playwright: admin flow and operator redirect.

### Manual Testing Steps:

1. Save three weights at once and check there is one entry with three lines.
2. Save without changing anything and check no entry appears.
3. Sign in as the operator and open `/admin/history`; expect the dashboard.

## Performance Considerations

One query of at most 306 rows. No index is needed at this table size.

## Migration Notes

None. The `20261005120000_weights_admin.sql` migration must already be applied to the cloud project for local runs.

## References

- Roadmap: `context/foundation/roadmap.md` (S-05)
- Table and RLS: `supabase/migrations/20261005120000_weights_admin.sql:14-59`
- Loader pattern: `src/lib/weights-load.ts:18-31`
- Page pattern: `src/pages/admin/weights.astro`

## Progress

> Convention: `- [ ]` pending, `- [x]` done. Append ` — <commit sha>` when a step lands. Do not rename step titles. See `references/progress-format.md`.

### Phase 1: History data

#### Automated

- [x] 1.1 Unit tests pass, including the new history tests: `npm test` — dccc495
- [x] 1.2 Type check passes: `npx astro sync && npx astro check` — dccc495
- [x] 1.3 Lint passes: `npm run lint` — dccc495

### Phase 2: History screen

#### Automated

- [x] 2.1 Full check passes: `npx astro sync && npm run lint && npm test && npx astro check && npm run build` — 38a5147

#### Manual

- [x] 2.2 CI `smoke` job passes on the pull request — 38a5147
- [x] 2.3 Admin saves three weights and sees one new entry with three `old → new` lines and the correct Polish local time — 38a5147
- [x] 2.4 The history link works from the weights screen, and both back links work — 38a5147

### Phase 3: Browser test

#### Automated

- [x] 3.1 New spec passes: `npx playwright test tests/e2e/weight-history.spec.ts` — 245b077
- [x] 3.2 Whole suite passes: `npx playwright test` — 245b077
- [x] 3.3 Lint passes: `npm run lint` — 245b077

#### Manual

- [x] 3.4 After the run, the weights screen shows the same values as before it — 245b077
