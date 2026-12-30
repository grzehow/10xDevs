<!-- IMPL-REVIEW-REPORT -->

# Implementation Review: Weight Change History

- **Plan**: context/changes/weight-change-history/plan.md
- **Scope**: Full plan
- **Reviewed phases**: 1, 2, 3
- **Date**: 2026-12-30
- **Verdict**: APPROVED
- **Findings**: 0 critical 1 warning 3 observations

## Verdicts

| Dimension           | Verdict |
| ------------------- | ------- |
| Plan Adherence      | PASS    |
| Scope Discipline    | PASS    |
| Safety & Quality    | WARNING |
| Architecture        | PASS    |
| Pattern Consistency | PASS    |
| Success Criteria    | PASS    |

Checks run for this review: `astro sync`, `lint` (0 errors, 1 warning in weights.astro), `npm test` (125 passed), `astro check` (0 errors), `build`, `npx playwright test` (5 passed). `npm run smoke` was not run locally; the CI `smoke` job passes on PR #22 at f6bd711.

## Findings

### F1 — Browser test can leave a live weight changed

- **Severity**: ⚠️ WARNING
- **Impact**: 🔎 MEDIUM — real tradeoff; pause to reason through it
- **Dimension**: Safety & Quality
- **Location**: tests/e2e/weight-history.spec.ts:32-57
- **Detail**: The spec writes the service multiplier to the cloud project. A run killed after the save leaves it off by 1, and the next run takes that value as the original. Two overlapping runs (`--repeat-each`, or two machines) can also leave it wrong while both pass: A reads 1 and saves 2, B reads 2 and saves 3, A restores 1, B restores 2. The killed-run case is documented in the spec header and test-stack.md; the overlap case is not.
- **Fix A ⭐ Recommended**: Document the overlap rule and the check after an aborted run in the spec header and test-stack.md.
  - Strength: A two-line edit; the plan already accepts writing to the cloud project.
  - Tradeoff: Relies on the person running the tests.
  - Confidence: HIGH — the gap is only in the written warning.
  - Blind spot: None significant.
- **Fix B**: Point E2E runs at a separate Supabase project.
  - Strength: Removes the risk to live weights and keeps test rows out of the real history.
  - Tradeoff: A second cloud project to create and migrate (no Docker on this machine).
  - Confidence: MEDIUM — setup cost not checked.
  - Blind spot: Free-plan project limit not checked.
- **Decision**: FIXED via Fix A

### F2 — Smoke history check can pass on an entry from an earlier run

- **Severity**: 👁 OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Safety & Quality
- **Location**: scripts/smoke.mjs:78-89
- **Detail**: Against a long-lived database, if history writes stopped, the newest entry would be the previous run's restore with the same `data-new` values, and the step would pass. CI starts a fresh local Supabase, so it is not affected.
- **Fix**: Record the newest entry's `datetime` before the first save and require a different one after the restore.
- **Decision**: FIXED (entry time compared with the one before the save)

### F3 — Multi-statement database edits distort grouping and `hasOlder`

- **Severity**: 👁 OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Safety & Quality
- **Location**: src/lib/weight-history.ts:61, :109
- **Detail**: `changed_at` is the transaction time, so several UPDATEs in one manual transaction become one entry that can list a weight twice. Entries with more than six rows also mean 306 rows may hold 50 or fewer saves: the oldest can be cut off while `hasOlder` is false. App saves are not affected.
- **Fix**: Accept as is; only manual SQL can trigger it.
- **Decision**: SKIPPED

### F4 — `updated` date in test-stack.md not bumped

- **Severity**: 👁 OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Pattern Consistency
- **Location**: context/foundation/test-stack.md:20
- **Detail**: The file gained two lines in this change but still says `updated: 2026-12-22`.
- **Fix**: Set it to 2026-12-30.
- **Decision**: FIXED
