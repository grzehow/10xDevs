# CSV error messages — Plan Brief

> Full plan: `context/changes/csv-error-messages/plan.md`

## What & Why

Roadmap item S-03 (PRD US-02, FR-006). An operator who uploads a bad CSV today sees one generic message for every kind of problem. They need the message to name the problem so they can fix the file during an incident and upload it again. The same change closes the R4 half of the observability audit, so bad uploads show up in the logs with a reason.

## Starting Point

`rankTickets` returns a bare `{ ok: false }` and `rankUpload` folds every rejection path, parser and upload level, into `error: "file"`. `dashboard.astro` maps that to one Polish string and carries a `TODO(S-03)`. Whole-file rejection is already tested and is a PRD guardrail. The log seam already has `reason` and `rows` fields.

## Desired End State

A bad file shows one message that names the problem. For a row problem it gives the file line and the column name, and it never repeats the cell value or ticket id. Nothing from a rejected file is ranked. A corrected file uploaded straight afterwards ranks without signing in again. Every bad upload logs one warning with the reason and row count.

## Key Decisions Made

| Decision                      | Choice                                                                                          | Why (1 sentence)                                                                     |
| ----------------------------- | ----------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| Case coverage                 | One message per cause, 14 reasons (header, row, file and upload)                                | The roadmap's open question is closed without a catch-all that hides new cases.      |
| Several problems in one file  | Report the first problem only                                                                   | Keeps the single pass with early exit and the whole-file-rejection tests valid.      |
| Location                      | File line (header is line 1) and column name, no cell value                                     | The operator finds the cell fast and nothing from the file reaches the page or logs. |
| Where wrong separator applies | Header and rows                                                                                 | The PRD names "zły separator", and a semicolon file can fail on either.              |
| Logging                       | `logWarn` with `reason` and `rows`, plus a bound `formData()` catch; `weights.astro` left alone | Closes R4 inside the CSV path this change owns.                                      |
| Tests                         | Unit per reason plus smoke through `data-reason`                                                | Covers every reason and the re-upload criterion without asserting Polish copy.       |
| Message copy                  | Pure `src/lib/upload-errors.ts` over a closed reason union                                      | A reason without a message fails `astro check`, and `node:test` can reach it.        |

## Scope

**In scope:** parser reasons with line and column; upload-level reasons; Polish messages on the dashboard; `upload.rejected` warning; unit and smoke coverage; follow-up note and verify skill count.

**Out of scope:** listing all problems; echoing values; partial acceptance; changes to scoring, order or limits; the `weights.astro` catch (W4); per-upload size or timing logs (R5); Playwright; quoted CSV fields.

## Architecture / Approach

The parser is the single source of the reason. It checks in a fixed order (empty file, header, header only, row cap, then rows) and stops at the first problem. `rankUpload` adds two upload-level reasons and logs every rejection in one place. `describeRejection` maps a reason to Polish text, and the page renders it with `data-reason`, `data-line` and `data-column` attributes so smoke can assert on codes instead of wording.

## Phases at a Glance

| Phase                                    | What it delivers                                                            | Key risk                                                    |
| ---------------------------------------- | --------------------------------------------------------------------------- | ----------------------------------------------------------- |
| 1. Parser reasons                        | `rankTickets` returns a typed rejection with line and column                | Off-by-one line numbers with BOM, CRLF or blank lines       |
| 2. Upload plumbing, logging and messages | Reason passed through, logged, shown as Polish copy                         | A log line or message leaking a cell value or ticket id     |
| 3. Smoke coverage and bookkeeping        | Live checks for bad file per category and re-upload; follow-up note updated | Smoke needs a running server and the cloud Supabase project |

**Prerequisites:** S-01 is in place. A running preview with the cloud Supabase project, for the manual smoke run.
**Estimated effort:** about 1-2 sessions across 3 phases.

## Open Risks & Assumptions

- A bad file with unreadable weights still shows the weights error, because weights load before parsing. This order is unchanged.
- Row count is logged on rejections only. Per-upload size and timing logs (R5) stay open for the PRD owner.
- Each bad upload now logs a warning. Alerts on `upload.rejected` should threshold on rate (see follow-up F7).
- Files with bare `\r` line endings are read as one line and get a header reason. This is existing behavior.

## Success Criteria (Summary)

- Each of the six bad-file categories shows a message naming the problem, with the right line and column.
- A corrected file uploaded right after a bad one ranks in the same session.
- No ticket id or cell value appears on the page or in the logs for a rejected file.
