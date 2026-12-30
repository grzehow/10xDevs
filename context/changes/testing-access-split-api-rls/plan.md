# Plan: access split tests

1. Smoke: operator POST, disguised admin paths, and direct Supabase API attempts with the operator's token, closed by a
   "weights unchanged" check. Probes change nothing even if a rule is broken, except the history insert.
2. pgTAP and unit: history is append-only; `user_metadata` role ignored.
3. Cookbook (§6.4) and docs.

## Progress

- [x] 1 Smoke steps (operator part run locally against the cloud project; fails when `ADMIN_ROUTES` is emptied)
- [x] 2.1 Unit test in `session.test.ts`
- [ ] 2.2 pgTAP assertions pass in CI (no Docker locally)
- [x] 3 Docs
