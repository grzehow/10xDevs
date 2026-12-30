# Research: access split (Risk #4)

## Where access is decided

- `src/middleware.ts` + `src/lib/gate.ts`: `/admin` prefix, role from `resolveSession`.
- `src/lib/session.ts`: role read from `app_metadata` only.
- `supabase/migrations/`: RLS on `scoring_weights` (admin UPDATE only) and `scoring_weight_changes` (admin SELECT only),
  column grant `update (value)`, role check in `update_scoring_weights()`.

## Already covered

- `gate.test.ts`: every session and route kind.
- pgTAP: operator, anon and no-role denials on weights and the save function, with hand-made JWT claims.
- smoke: anonymous and operator GET of both admin screens.

## Gaps

1. No operator POST to `/admin/weights`.
2. Nothing shows the policies hold for a token Supabase really issues (pgTAP fabricates the claims).
3. No check of disguised admin paths. `/%61dmin/...` does reach the admin pages; only the decoded prefix check stops it.
4. No check that a role in user-writable `user_metadata` grants nothing.
5. No test that history rows cannot be updated or deleted.

No production defect found.
