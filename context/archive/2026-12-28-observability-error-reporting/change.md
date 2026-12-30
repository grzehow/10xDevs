---
change_id: observability-error-reporting
title: Add a PII-free logging seam and stop discarding Supabase errors
status: archived
created: 2026-12-28
updated: 2026-12-30
archived_at: 2026-12-30T13:04:34Z
---

## Notes

Source: `context/audits/observability/2026-12-28_sign-in-session-gate-csv-ranking-admin-weights.md` (fix order in section 6).

Turn the logger and error-handling fix into a change:

- Add a shared PII-free logging seam (`src/lib/log.ts`). Log error names, statuses and codes only; never emails, ticket ids, file contents or weight values.
- Stop discarding Supabase errors at the call sites: middleware `getUser` (S1, S2), signin (S3), signout (S5), dashboard `loadWeights` (R1), admin weights load and save (W1, W2, W3). Ignore `AuthSessionMissingError` so anonymous requests do not become log lines.
- Return real 5xx/503 statuses for server-side failures (R3, S1, S3, W2).
- Log when `createClient()` returns `null` (S4).
- Bind the catches in `upload.ts` (R2).

Out of scope for now: a reason code from `rankTickets` (R4, tracked as S-03) and size or row-count context (R5, needs PRD owner sign-off).
