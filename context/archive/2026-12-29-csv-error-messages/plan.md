# CSV error messages Implementation Plan

## Overview

Roadmap item S-03 (PRD US-02, FR-006). Today every rejected upload shows one generic message. After this change, the parser reports the first problem as a typed reason with the file line and column where one applies, and the dashboard shows a Polish message that names it. The file is still rejected as a whole. The operator can fix the file and upload it again in the same session. The upload path also logs the reason and row count, which closes the R4 half of the observability audit follow-up.

## Current State Analysis

- `rankTickets` returns a bare `{ ok: false }` at five exits (`src/lib/ranking.ts:45,47,52,54,55`). It stops at the first bad row.
- `rankUpload` folds those and its own upload-level rejections (oversized `Content-Length`, `formData()` failure, missing or non-file field, file over `MAX_BYTES`) into `error: "file"` (`src/lib/upload.ts:9,15,17,29`). The `formData()` catch at line 14 is bare.
- `dashboard.astro:9-10` maps `"file"` to one Polish string. A `TODO(S-03)` sits at line 7. The alert renders with `data-error` (`dashboard.astro:52-56`). A file error returns HTTP 200 and a weights error returns 503 (`dashboard.astro:25`).
- Tests lock in whole-file rejection with `{ ok: false }` and `error: "file"` assertions (`ranking.test.ts:79-134`, `upload.test.ts:30-113`). `smoke.mjs:131-145` asserts `data-error="file"` and no `data-ticket-id`. None of them assert the Polish copy.
- The log seam already has `reason` and `rows` fields and a `logWarn` (`src/lib/log.ts:8-17,86`). The audit follow-up (`context/changes/observability-error-reporting/follow-ups/review-fixes.md:7`) asks for "reason and row count only, never ticket ids or contents".
- The form already POSTs to `/dashboard`, so re-uploading in the same session works today. It has no automated check.

## Desired End State

An operator who uploads a bad file sees one message that names the problem. For a row problem it gives the file line (the header is line 1) and the column name, for example "Wiersz 4: nieznana wartość w kolumnie severity". The message never repeats the cell value or ticket id. Nothing is ranked from a rejected file. A corrected file uploaded straight afterwards ranks normally. Every bad upload leaves one `upload.rejected` warning with the reason and row count and no file content.

Verify: unit tests cover every reason, smoke covers one bad file per category and the corrected re-upload, and a manual pass in the browser confirms the wording.

### Key Discoveries:

- Whole-file rejection and the early exit are PRD guardrails and are already tested, so the new parser keeps the single pass and stops at the first problem (`ranking.ts:51-67`).
- `rankUpload` loads weights before it parses the file (`upload.ts:19-28`). A bad file with unreadable weights therefore shows the weights error. That order stays as it is.
- `LogFields` is a fixed whitelist (`log.ts:8-19`). `line` and `column` are not on it, so the log carries `reason` and `rows` only, as agreed.
- Tests should not assert Polish copy (test-plan anti-pattern, `testing-csv-ingestion-contract/research.md:60`). Smoke asserts a stable `data-reason` attribute instead.

## What We're NOT Doing

- No list of all problems. Only the first one is reported (decided).
- No echo of cell values or ticket ids on the page or in logs.
- No partial acceptance and no change to the HTTP status of a file error (stays 200).
- No change to scoring, ordering, the CSV column order or the 1000-row and 1 MiB limits.
- No change to `weights.astro`. The W4 half of the audit follow-up (`weights.astro:31`) stays open.
- No per-upload size or timing log (audit R5, needs PRD owner sign-off). Row count is logged on rejections only.
- No change to the order weights-then-parse in `rankUpload`.
- No Playwright test and no quoted-field CSV support.

## Implementation Approach

Make the parser the single source of the reason, then carry it outward. Phase 1 changes only `ranking.ts` and its tests. `upload.ts` still compiles because it only reads `ranked.ok`, so the phase ends green. Phase 2 adds the upload-level reasons, the logging and the Polish copy in a pure, testable module, and renders it. Phase 3 adds smoke coverage and updates the bookkeeping. The reason union is closed and the copy table is a `Record` over it, so a reason without a message fails `astro check`.

### Reasons (14)

| Source | Reason                                                          | Line     | Column                                        |
| ------ | --------------------------------------------------------------- | -------- | --------------------------------------------- |
| file   | `empty_file` (no lines)                                         | none     | none                                          |
| file   | `header_only` (header, no rows)                                 | none     | none                                          |
| file   | `too_many_rows` (over `MAX_ROWS`)                               | none     | none                                          |
| header | `wrong_separator`                                               | 1        | none                                          |
| header | `missing_column`                                                | 1        | first missing name                            |
| header | `extra_column`                                                  | 1        | none                                          |
| header | `column_order`                                                  | 1        | none                                          |
| row    | `wrong_separator`                                               | row line | none                                          |
| row    | `wrong_cell_count` (a blank line mid-file lands here)           | row line | none                                          |
| row    | `empty_cell`                                                    | row line | column name                                   |
| row    | `duplicate_id` (reported on the second occurrence)              | row line | `ticket_id`                                   |
| row    | `unknown_severity`                                              | row line | `severity`                                    |
| row    | `invalid_count` (non-numeric, negative, decimal, over 9 digits) | row line | `number_of_customers` or `number_of_services` |
| upload | `file_too_large`, `unreadable_upload`                           | none     | none                                          |

`wrong_separator` is one reason used for both the header and rows, so it appears twice in the table. The union has 14 members: 12 parse reasons (`ParseReason`) and 2 upload reasons (`UploadReason`).

## Phase 1: Parser reasons

### Overview

`rankTickets` returns a typed rejection instead of a bare `{ ok: false }`. Scoring, sorting and the success shape are untouched.

### Changes Required:

#### 1. Parser result

**File**: `src/lib/ranking.ts`

**Intent**: Replace each of the five `{ ok: false }` exits with a rejection that names the first problem. The file is checked in a fixed order, so the same bad file always gives the same reason.

**Contract**: Export `ParseReason` (the 12 parse reasons above), `ParseRejection` and the new `RankResult`. Omit keys that do not apply instead of setting them to `undefined`, so `deepEqual` assertions stay exact.

```ts
export interface ParseRejection {
  reason: ParseReason;
  rows: number; // data lines in the file (header and trailing blank lines excluded); safe to log
  line?: number; // 1-based file line, header is 1
  column?: string; // a fixed column name from the schema, never file content
}
export type RankResult = { ok: true; tickets: RankedTicket[] } | { ok: false; rejection: ParseRejection };
```

Check order, which is load-bearing:

1. No lines after trimming trailing blanks → `empty_file`.
2. Header, on line 1: a single cell containing `;` or a tab → `wrong_separator`. Then any expected name absent → `missing_column` with the first missing name in schema order. Then all four present but more than four cells → `extra_column`. Then all four present in a different order → `column_order`.
3. No data lines → `header_only`.
4. More than `MAX_ROWS` data lines → `too_many_rows`. This stays ahead of the row scan so the work stays bounded.
5. Rows in file order, stopping at the first problem. Within a row: a single cell containing `;` or a tab → `wrong_separator`; cell count not 4 → `wrong_cell_count`; an empty cell → `empty_cell` (first empty column in order); an id already seen → `duplicate_id`; severity not known → `unknown_severity`; customers count invalid → `invalid_count` on `number_of_customers`; then services on `number_of_services`.

Line numbers come from the position in the split lines after the BOM is stripped, so CRLF, BOM and mid-file blank lines do not shift them. The existing `COUNT` rule and `Object.hasOwn` severity check stay as they are.

#### 2. Parser tests

**File**: `src/lib/ranking.test.ts`

**Intent**: Replace the `{ ok: false }` assertions in "rejects invalid files", "one invalid row after valid rows rejects the whole file" and "rejects hostile counts and severities" with specific rejections, and add one case per reason.

**Contract**: A small helper builds the expected rejection. Cover: every reason once with its line and column; the check order (header problem beats a bad row, empty cell beats invalid count, duplicate id beats unknown severity); first problem wins when two rows are bad (unknown severity on line 3 and empty cell on line 7 gives line 3); line numbers survive BOM, CRLF and a blank line before a bad row; a hostile value (`__proto__`, `"2"`, `1e3`) gives the same reason as before and its text appears nowhere in the rejection. The scoring, tie-break, determinism and BOM/CRLF acceptance tests are not edited.

### Success Criteria:

#### Automated Verification:

- Unit tests pass, with the scoring, tie-break and determinism tests unedited: `npm test`
- Type check passes: `npx astro sync && npx astro check`
- Linting passes: `npm run lint`

#### Manual Verification:

- Stryker narrowed to the rejection branches of `rankTickets` (`npx stryker run --mutate "src/lib/ranking.ts:<range>"`) is run, and each survived mutant is reviewed one by one. An assertion is added only for a mutant that changes a reason, line or column.

**Implementation Note**: After completing this phase and all automated verification passes, pause here for manual confirmation from the human that the manual testing was successful before proceeding to the next phase. Phase blocks use plain bullets. The corresponding `- [ ]` checkboxes for these items live in the `## Progress` section at the bottom of the plan.

---

## Phase 2: Upload plumbing, logging and messages

### Overview

`rankUpload` passes the rejection through and logs it. A pure module turns a rejection into Polish copy. The dashboard renders it and the `TODO(S-03)` goes away.

### Changes Required:

#### 1. Upload result and logging

**File**: `src/lib/upload.ts`

**Intent**: Give every `error: "file"` result a rejection. Bind the `formData()` catch and keep its cause. Log each rejection once.

**Contract**: Export `UploadReason = "file_too_large" | "unreadable_upload"`, `Rejection = { reason: UploadReason } | ParseRejection` and the result type `{ ok: false; error: "file"; rejection: Rejection } | { ok: false; error: "weights" } | { ok: true; tickets; weights }`.

- Oversized `Content-Length` and `file.size > MAX_BYTES` give `file_too_large`.
- A `formData()` failure, a missing `file` field and a `file` field that is not a `File` give `unreadable_upload`.
- A parser rejection passes through unchanged.
- One helper returns the result and calls `logWarn("upload.rejected", { reason, rows }, cause?)`. `rows` is present only for parser rejections. Only the `formData()` catch passes its error as the cause. The existing weights-failure branches and the weights-before-parse order are unchanged.

#### 2. Message copy

**File**: `src/lib/upload-errors.ts` (new)

**Intent**: One pure function that turns a `Rejection` into the Polish message shown on the page. It lives in `src/lib` so `node:test` can reach it.

**Contract**: `describeRejection(rejection: Rejection): string`, backed by a `Record<Rejection["reason"], …>` so a missing reason fails type checking. Row reasons include the line and column in the text. Header reasons also show the expected header `ticket_id,severity,number_of_customers,number_of_services`. `too_many_rows` and `file_too_large` state the limits from `MAX_ROWS` and `MAX_BYTES`. Every message says the file was rejected as a whole and nothing was ranked. No message takes a cell value or ticket id as input.

#### 3. Dashboard rendering

**File**: `src/pages/dashboard.astro`

**Intent**: Show `describeRejection` for file errors. Remove the generic `FILE_ERROR` and the `TODO(S-03)` comment.

**Contract**: The alert keeps `role="alert"` and `data-error="file"`, and adds `data-reason`, plus `data-line` and `data-column` when present. These carry the reason code, a line number and a schema column name only. `WEIGHTS_ERROR` and the 503 behavior are unchanged.

#### 4. Tests

**Files**: `src/lib/upload.test.ts`, `src/lib/upload-errors.test.ts` (new)

**Intent**: Update the existing `{ ok: false, error: "file" }` assertions to include the rejection. Add logging and copy tests.

**Contract**:

- In `upload.test.ts`: each upload-level case gives its reason; a parser rejection comes through with its line; one `upload.rejected` warning is logged per rejection with `reason` and `rows` only (mock `console.warn`, as the existing weights test mocks `console.error`); a file whose ticket id and cell value are distinctive strings never shows them in the logged output; the `formData()` failure logs its cause.
- In `upload-errors.test.ts`: every reason yields a non-empty message; row reasons contain their line number and column name; header reasons contain the expected header. The tests do not compare Polish sentences.

### Success Criteria:

#### Automated Verification:

- Unit tests pass: `npm test`
- Type check passes, which also proves every reason has a message: `npx astro sync && npx astro check`
- Linting passes: `npm run lint`
- Build passes: `npm run build`
- `TODO(S-03)` no longer appears under `src/` (search for it)

#### Manual Verification:

- In the browser, one bad file for each of: semicolon separator, missing column, empty cell, unknown severity, duplicate ticket id, header only. Each shows a message that names the problem, with the correct file line and column for row problems.
- Uploading a corrected file right after a bad one ranks it without signing in again.
- Each bad upload leaves one `upload.rejected` warning in the server console with reason and rows, and no ticket id or cell value.

**Implementation Note**: After completing this phase and all automated verification passes, pause here for manual confirmation from the human that the manual testing was successful before proceeding to the next phase.

---

## Phase 3: Smoke coverage and bookkeeping

### Overview

Prove the page-level contract over live HTTP and record what is closed and what is still open.

### Changes Required:

#### 1. Smoke steps

**File**: `scripts/smoke.mjs`

**Intent**: Check reasons through `data-reason`, never through Polish copy. Place the new steps in the operator section, before sign-out.

**Contract**:

- Extend "dashboard rejects file with a bad row" to also expect `data-reason="unknown_severity"` and `data-line="3"`. The valid row stays first, so skipping the bad row would still render it.
- Add a step that uploads a semicolon-separated file and expects `data-reason="wrong_separator"` with no `data-ticket-id`.
- Add a step that uploads a header-only file and expects `data-reason="header_only"`.
- Add a step that uploads a bad file and then a corrected one with the same cookie jar, expecting a `data-reason` on the first response and a ranked `data-ticket-id` on the second (the shape of the existing reproducibility step).

#### 2. Bookkeeping

**Files**: `context/changes/observability-error-reporting/follow-ups/review-fixes.md`, `.claude/skills/verify/SKILL.md`

**Intent**: Record what this change closed and keep the verify skill's smoke description true.

**Contract**: In `review-fixes.md`, split the "R4 + W4" item so R4 and the `upload.ts` catch are ticked and the `weights.astro:31` half stays open. In `SKILL.md:30`, replace the "9 assertions" count with the current number of steps in `scripts/smoke.mjs`.

### Success Criteria:

#### Automated Verification:

- Linting passes, `scripts/smoke.mjs` included: `npm run lint`
- The smoke script parses: `node --check scripts/smoke.mjs`

#### Manual Verification:

- `npm run smoke` passes, including the new steps, against a running preview and the cloud Supabase project (local Supabase needs Docker, which this machine lacks). The run leaves the weights as it found them.
- `review-fixes.md` shows R4 ticked and the `weights.astro` half still open, and the count in `SKILL.md` matches the `steps` array.

**Implementation Note**: After completing this phase and all automated verification passes, pause here for manual confirmation from the human that the manual testing was successful.

---

## Testing Strategy

### Unit Tests:

- `ranking.test.ts`: one case per parse reason with line and column, the check order, first problem wins, line numbers with BOM, CRLF and blank lines, hostile values not echoed.
- `upload.test.ts`: upload-level reasons, a parser rejection passing through, one warning per rejection, no file content in the log.
- `upload-errors.test.ts`: every reason has a message, and row messages carry the line and column.

### Integration Tests:

- Smoke: one bad file per category and a bad-then-corrected sequence in one session, asserted through `data-reason`.

### Manual Testing Steps:

1. Upload a semicolon-separated file, a file missing `number_of_services`, a file with an empty cell on line 4, one with `urgent` as severity and one with a repeated ticket id. Check the wording and the line numbers.
2. Upload a corrected file straight after and check the list ranks.
3. Watch the server console during these runs and confirm one `upload.rejected` line per bad upload with no ticket ids.

## Performance Considerations

None beyond the current limits. The parser still makes a single pass with an early exit, and the header checks run before the row cap.

## Migration Notes

None. No schema, config or data change.

## References

- Roadmap item: `context/foundation/roadmap.md:142` (S-03). PRD: US-02, FR-006 (`prd.md:108-117,173`).
- Audit follow-up: `context/changes/observability-error-reporting/follow-ups/review-fixes.md:7` (R4 closed here, W4 `weights.astro` half open).
- Parser: `src/lib/ranking.ts:42-76`. Upload: `src/lib/upload.ts:4-30`. Page: `src/pages/dashboard.astro:7-26,52-56`. Log seam: `src/lib/log.ts:8-19,86`.
- Smoke: `scripts/smoke.mjs:130-145,163-187`. Prior tests: `src/lib/ranking.test.ts:79-134`, `src/lib/upload.test.ts:30-113`.
- Prior plans that deferred this work: `context/changes/csv-upload-ranked-list/plan.md:28`, `context/changes/testing-csv-ingestion-contract/plan.md:34`.

## Progress

> Convention: `- [ ]` pending, `- [x]` done. Append ` — <commit sha>` when a step lands. Do not rename step titles. See `references/progress-format.md`.

### Phase 1: Parser reasons

#### Automated

- [x] 1.1 Unit tests pass, with the scoring, tie-break and determinism tests unedited: `npm test` — 1a70af2
- [x] 1.2 Type check passes: `npx astro sync && npx astro check` — 1a70af2
- [x] 1.3 Linting passes: `npm run lint` — 1a70af2

#### Manual

- [x] 1.4 Stryker narrowed to the rejection branches of `rankTickets` is run, and each survived mutant is reviewed one by one — 1a70af2

### Phase 2: Upload plumbing, logging and messages

#### Automated

- [x] 2.1 Unit tests pass: `npm test` — 1daa3d3
- [x] 2.2 Type check passes, which also proves every reason has a message: `npx astro sync && npx astro check` — 1daa3d3
- [x] 2.3 Linting passes: `npm run lint` — 1daa3d3
- [x] 2.4 Build passes: `npm run build` — 1daa3d3
- [x] 2.5 `TODO(S-03)` no longer appears under `src/` — 1daa3d3

#### Manual

- [x] 2.6 One bad file per category shows a message that names the problem, with the correct line and column for row problems — 1daa3d3
- [x] 2.7 Uploading a corrected file right after a bad one ranks it without signing in again — 1daa3d3
- [x] 2.8 Each bad upload leaves one `upload.rejected` warning with reason and rows and no ticket id or cell value — 1daa3d3

### Phase 3: Smoke coverage and bookkeeping

#### Automated

- [x] 3.1 Linting passes, `scripts/smoke.mjs` included: `npm run lint` — 0962154
- [x] 3.2 The smoke script parses: `node --check scripts/smoke.mjs` — 0962154

#### Manual

- [x] 3.3 `npm run smoke` passes, including the new steps, against a running preview and the cloud Supabase project — 0962154
- [x] 3.4 `review-fixes.md` shows R4 ticked and the `weights.astro` half open, and the count in `SKILL.md` matches the `steps` array — 0962154
