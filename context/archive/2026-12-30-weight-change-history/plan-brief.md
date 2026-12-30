# Weight Change History — Plan Brief

> Full plan: `context/changes/weight-change-history/plan.md`

## What & Why

An admin-only screen showing what weights were changed, when, and from which account (roadmap S-05, FR-010). After an outage it lets the team work out which weights applied earlier.

## Starting Point

The history table, its trigger and admin-only read access already exist from S-04. Nothing displays the rows.

## Desired End State

From the weights screen the administrator opens `/admin/history` and sees one entry per save, newest first, with Polish local time, the account and each weight as `old → new`. The operator cannot open it.

## Key Decisions Made

| Decision              | Choice                                        | Why (1 sentence)                                             |
| --------------------- | --------------------------------------------- | ------------------------------------------------------------ |
| Grouping              | One entry per save                            | Matches how the admin acts, and a save shares one timestamp. |
| How much              | Newest 50 saves, with a notice if older exist | Keeps the page short and under the 1000-row cap.             |
| Location              | Separate `/admin/history` page                | A history load failure cannot affect saving weights.         |
| Edits outside the app | Labelled "Zmiana bezpośrednio w bazie"        | Readable and honest that the app was not used.               |
| Verification          | Unit tests, smoke and a browser E2E spec      | Covers the save-to-history path in a real browser.           |
| E2E writes            | Save a weight, then restore it                | Exercises the whole admin flow.                              |
| E2E in CI             | No, local only                                | Keeps CI work out of this change.                            |

## Scope

**In scope:** history loader and tests, shared weight labels, the page, a link from the weights screen, smoke steps, one Playwright spec with admin credentials.

**Out of scope:** migrations, paging, filtering, export, undo, reason field, marking test-generated rows, a CI browser job.

## Architecture / Approach

`scoring_weight_changes` → `src/lib/weight-history.ts` (query, group, label, format) → `src/pages/admin/history.astro`. Access control comes from the existing `/admin` middleware rule and RLS.

## Phases at a Glance

| Phase             | What it delivers                    | Key risk                                          |
| ----------------- | ----------------------------------- | ------------------------------------------------- |
| 1. History data   | Tested loader and grouping          | Wrong time zone or 50-save boundary               |
| 2. History screen | Page, link, smoke steps             | Smoke assertions depending on accumulated history |
| 3. Browser test   | Admin flow and operator denial spec | Writes to the live cloud weights                  |

**Prerequisites:** S-04 migrations applied to the cloud project; `E2E_ADMIN_USERNAME` and `E2E_ADMIN_PASSWORD` in `.env`; `E2E_USERNAME` set to the operator account.
**Estimated effort:** about 1-2 sessions across 3 phases.

## Open Risks & Assumptions

- Each local E2E run adds 2 permanent history rows to the cloud project. If a run is killed before the restore, one weight stays off by 1 until fixed by hand.
- Smoke runs also add rows, and they appear in the screen like real changes.
- Grouping assumes one statement per save. A hand-written transaction changing the same weight twice would show as one entry.
- `context/foundation/test-plan.md` lists browser E2E as not planned; this change adds one by choice.

## Success Criteria (Summary)

- A saved change appears in the history with the right values, time and account.
- The operator and signed-out visitors are redirected away.
- Full check, CI smoke and the Playwright suite pass.
