---
change_id: testing-access-split-api-rls
title: Test rollout phase 3 — access split at API and RLS
status: implementing
created: 2026-12-30
updated: 2026-12-30
---

## Notes

Rollout Phase 3 of context/foundation/test-plan.md. Risk #4: the operator account reaches `/admin/*` or writes weights
through the API or database, not only the UI. Research, plan and implementation were run in one session at the owner's
request.
