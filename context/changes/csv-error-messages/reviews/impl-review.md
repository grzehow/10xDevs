<!-- IMPL-REVIEW-REPORT -->

# Implementation Review: CSV error messages

- **Plan**: context/changes/csv-error-messages/plan.md
- **Scope**: Full plan
- **Reviewed phases**: 1, 2, 3
- **Date**: 2026-12-29
- **Verdict**: NEEDS ATTENTION
- **Findings**: 0 critical, 3 warnings, 4 observations

## Verdicts

| Dimension           | Verdict |
| ------------------- | ------- |
| Plan Adherence      | PASS    |
| Scope Discipline    | WARNING |
| Safety & Quality    | WARNING |
| Architecture        | PASS    |
| Pattern Consistency | WARNING |
| Success Criteria    | PASS    |

Automated criteria rerun: `npm test` 109/109, `astro check` 0 errors, `npm run lint` 0 errors (1 existing warning in `weights.astro:111`), `npm run build` and `node --check scripts/smoke.mjs` pass, no `TODO(S-03)` under `src/`. `npm run smoke` and Stryker were not rerun.

## Findings

### F1 — Every line is parsed before the row cap

- **Severity**: ⚠️ WARNING
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Safety & Quality
- **Location**: src/lib/ranking.ts:79
- **Detail**: All lines are split and trimmed before the `MAX_ROWS` check; before this change an oversized file was rejected straight after the line split. A 1 MiB file of about 524k short lines took about 205 ms locally, against 18 ms for the line split. Bounded only by `MAX_BYTES`, so the comment "so the work stays bounded" overstates it.
- **Fix**: Parse the header alone, run the header, `header_only` and `too_many_rows` checks, then map the data rows. Reason order is unchanged.
- **Decision**: FIXED

### F2 — Two copy tests cannot fail

- **Severity**: ⚠️ WARNING
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Pattern Consistency
- **Location**: src/lib/upload-errors.test.ts:31, :59
- **Detail**: The "non-empty message" test passes with an empty per-reason message, because the "file rejected as a whole" sentence is always appended. The "missing column names the column" test matches the column inside the expected header printed in the same message. No test checks the whole-file sentence the plan requires.
- **Fix**: Assert each message ends with the sentence and has text before it; assert `kolumny number_of_services` for the missing column.
- **Decision**: FIXED

### F3 — Stryker config loads an undeclared dependency

- **Severity**: ⚠️ WARNING
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Scope Discipline
- **Location**: package.json:42, stryker.config.json:5
- **Detail**: Unplanned tooling staged into Phase 1 at the user's request. The config loads `@muirjs/siryn-node-test`, which is only a transitive dependency of the re-export shim `@muirsiryn/nodetest`, so it works only through npm hoisting. Both packages are 0.0.3 with a single maintainer; they have provenance and no install scripts, but were not fully audited.
- **Fix**: Depend on `@muirjs/siryn-node-test` (pinned 0.0.3) directly and remove the shim.
- **Decision**: FIXED

### F4 — .nvmrc is older than the runner requires

- **Severity**: OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Pattern Consistency
- **Location**: .nvmrc
- **Detail**: It says 22.14.0; the new packages require ^22.20.0 or later majors, and tests already need 22.18.
- **Fix**: Raise `.nvmrc` to 22.20 or later.
- **Decision**: FIXED

### F5 — extra_column before column_order is not pinned

- **Severity**: OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Pattern Consistency
- **Location**: src/lib/ranking.test.ts:153
- **Detail**: The only extra-column case appends a fifth column, so swapping the two checks still passes.
- **Fix**: Add a case with the extra column first (`note,ticket_id,…`).
- **Decision**: FIXED

### F6 — data-column is never checked

- **Severity**: OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Pattern Consistency
- **Location**: src/pages/dashboard.astro:59
- **Detail**: No test or smoke step asserts the attribute.
- **Fix**: Add `data-column="severity"` to the bad-row smoke step.
- **Decision**: FIXED

### F7 — Weak no-leak assertion for quoted values

- **Severity**: OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Pattern Consistency
- **Location**: src/lib/ranking.test.ts:245
- **Detail**: For `"2"` and `"major"` the check cannot fail because `JSON.stringify` escapes the quotes. The `deepEqual` above still protects the result.
- **Fix**: Compare against the JSON-escaped form of the value.
- **Decision**: FIXED
