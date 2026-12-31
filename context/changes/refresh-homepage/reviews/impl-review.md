<!-- IMPL-REVIEW-REPORT -->

# Implementation Review: Dashboard as the Home Page

- **Plan**: context/changes/refresh-homepage/plan.md
- **Scope**: Full plan
- **Reviewed phases**: 1, 2, 3, 4
- **Date**: 2026-12-31
- **Verdict**: NEEDS ATTENTION
- **Findings**: 0 critical, 2 warnings, 5 observations

## Verdicts

| Dimension           | Verdict |
| ------------------- | ------- |
| Plan Adherence      | PASS    |
| Scope Discipline    | PASS    |
| Safety & Quality    | WARNING |
| Architecture        | PASS    |
| Pattern Consistency | WARNING |
| Success Criteria    | PASS    |

Checks re-run for this review: smoke (41 steps), Playwright (5 of 5), starter-name search (no matches), unit tests (137 pass), `astro check`, build. `npm run lint` exits 1 on this machine only because of CRLF line endings; with `endOfLine: auto` it has no errors and one older warning in `weights.astro`.

No way to open `/` without a session was found. This comes from reading the code, including Astro's routing, plus the smoke probes.

## Findings

### F1 — Keyboard focus ring is too faint

- **Severity**: ⚠️ WARNING
- **Impact**: 🔎 MEDIUM — real tradeoff; pause to reason through it
- **Dimension**: Safety & Quality
- **Location**: src/components/ui/button.tsx:8, src/pages/index.astro (row `summary`, weights link)
- **Detail**: `ring-ring/50` on the dark card is about 1.87:1 (calculated from the tokens, not measured), below the 3:1 minimum for a focus indicator. The plan required a visible ring on each control.
- **Fix A ⭐ Recommended**: Lighten `--ring` in the `.dark` tokens
  - Strength: one token change covers button, input, link and row.
  - Tradeoff: also affects any later view that uses the dark tokens; the 50% opacity still limits contrast, so the value must be checked.
  - Confidence: MED — the resulting ratio needs calculating.
  - Blind spot: not measured in a browser.
- **Fix B**: Use an opaque ring (`ring-ring`) in the components and the page
  - Strength: about 3.8:1 with the current token.
  - Tradeoff: edits shadcn files, which a later `shadcn add` can overwrite.
  - Confidence: MED
  - Blind spot: not measured in a browser.
- **Decision**: FIXED via Fix A (dark --ring 0.556 -> 0.8; about 3.3:1, calculated)

### F2 — Docs still describe `/dashboard`

- **Severity**: ⚠️ WARNING
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Plan Adherence
- **Location**: context/foundation/test-plan.md:58,88,134-135,154; CLAUDE.md.scaffold:31
- **Detail**: The test plan says the upload posts to `/dashboard` and cites smoke steps by their old "dashboard ..." names. The plan did not list these files.
- **Fix**: Update the current-state lines to `/` and the new step names.
- **Decision**: FIXED

### F3 — No focus indicator in Windows High Contrast

- **Severity**: OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Safety & Quality
- **Location**: src/components/ui/button.tsx:8, src/components/ui/input.tsx:11
- **Detail**: `outline-none` with a box-shadow ring leaves nothing visible in forced-colors mode. Not tested in a browser.
- **Fix**: Use `outline-hidden`.
- **Decision**: FIXED

### F4 — Pending state: can stick, and may not be announced

- **Severity**: OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Safety & Quality
- **Location**: src/pages/index.astro (page script)
- **Detail**: Stopping an upload with Esc leaves the button disabled until reload. A screen reader may not announce "Przetwarzanie…". Neither was tested.
- **Fix**: Re-enable on file input change; add a `role="status"` message.
- **Decision**: SKIPPED

### F5 — Large upload from an old tab is unverified

- **Severity**: OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Safety & Quality
- **Location**: src/pages/dashboard.astro:3
- **Detail**: The 307 replies without reading the body; smoke only sends a GET to `/dashboard`.
- **Fix**: Post a file near 1 MB to `/dashboard` on preview before merging.
- **Decision**: SKIPPED

### F6 — The UI rule is broader than the migrated code

- **Severity**: OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Pattern Consistency
- **Location**: AGENTS.md (UI section)
- **Detail**: The rule forbids literal colours in views; sign-in and admin views still use them.
- **Fix**: Say those views are not migrated yet.
- **Decision**: FIXED

### F7 — Renaming the local Supabase project

- **Severity**: OBSERVATION
- **Impact**: 🏃 LOW — quick decision; fix is obvious and narrowly scoped
- **Dimension**: Safety & Quality
- **Location**: supabase/config.toml:5
- **Detail**: A local stack started under the old name keeps its ports and data. Cloud and production are unaffected; this machine has no Docker.
- **Fix**: Run `npx supabase stop` before pulling on any machine that has a local stack.
- **Decision**: SKIPPED
