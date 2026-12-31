---
date: 2026-12-31T12:53:53+01:00
researcher: Claude
git_commit: 8de8004
branch: master
repository: 10xDevs
topic: "Make the dashboard the home page and remove the starter name"
tags: [research, codebase, ui, homepage, dashboard, routing, tokens, naming]
status: complete
last_updated: 2026-12-31
last_updated_by: Claude
last_updated_note: "Scope changed by the user: delete the welcome page, serve the dashboard at /, remove the 'Astro Starter' name. Replaces the earlier audit of the welcome page."
---

# Research: the dashboard as home page, without the starter name

## Research Question

What has to change, and what can break, when the dashboard becomes the home page?

## Decisions (user, 2026-12-31)

- Remove the "Astro Starter" name from the entire project.
- Remove the current welcome page.
- The dashboard page is the new home, with a proper title.

These replace the earlier open question "redirect or keep the landing page", and the earlier charges about the welcome page's colours, controls and cards: those are resolved by deletion.

## Summary

The view under audit is now `src/pages/dashboard.astro`, served at `/`. The move is more than a file rename: `/` is public today, and the route guard matches by prefix, so adding `"/"` to `PROTECTED_ROUTES` as it stands would also protect the sign-in page and loop. Source-only audit: the app was not run and no screenshot was taken.

Value source: `src/styles/global.css:6-111`. Shared components: `src/components/ui/`.

## Charges

### C1. A successful sign-in does not reach the work screen (accidental architecture)

- `src/pages/api/auth/signin.ts:30` redirects to `/`, which renders `Welcome.astro` with a "Sign In" button (`Welcome.astro:29-34`).
- **Effect:** the operator is asked to sign in again and has to find the small "Panel" link.
- **Fix:** serve the dashboard at `/`; delete `Welcome.astro` and `Topbar.astro` (in `src/`, `Topbar` is imported by `Welcome` alone).

### C2. Starter name and placeholder titles (accidental architecture)

- `Layout.astro:10` defaults the title to "10x Astro Starter" and `:14` sets `lang="en"`. `dashboard.astro:31,35` titles the screen "Panel". `dashboard.astro:40` is placeholder text ("Ta strona jest dostępna tylko dla zalogowanych użytkowników.").
- **Effect:** the tab and heading do not say what the tool is.
- **Fix:** title and heading "NOC Priority" (`context/foundation/prd.md:18`), `lang="pl"`, drop the placeholder line.

### C3. Literal colours instead of tokens (missing tokens)

- `dashboard.astro`: 13 matching lines, among them `:33-42`, `:48`, `:60`, `:72-105`.
- **Effect:** the error text (`:60`, `text-red-200`) and the controls do not follow the `destructive` and `ring` tokens.

### C4. Hand-made controls (missing shared component)

- Buttons at `dashboard.astro:46-51,103-108`, a bare file input at `:45`, the weights link at `:98`. None sets a `focus-visible` style; `ui/button.tsx:8` does.
- **Effect:** keyboard users do not get the app's focus ring.

### C5. No feedback while a file is being processed (missing state)

- `dashboard.astro:41-52` is a native form post with no pending state.
- **Effect:** the button can be pressed again while the upload is in flight. The delay is expected to be short (PRD limit: under 3 s for 200 tickets).

### Deferred

- Literal styling in `signin.astro`, the admin pages and `Banner.astro`: other views.
- `ui/LibBadge.astro` looks like an unused starter leftover (no import found in `src/`). It does not carry the name.

## Route move

| Item                 | Where                                                                                   | Needed                                                                   |
| -------------------- | --------------------------------------------------------------------------------------- | ------------------------------------------------------------------------ |
| Guard                | `middleware.ts:7,24`                                                                    | Protect `/` by **exact** match; `startsWith("/")` matches each path      |
| Non-admin redirect   | `gate.ts:26`, `gate.test.ts:11`                                                         | `/dashboard` to `/`                                                      |
| Upload route label   | `dashboard.astro:16`                                                                    | `/`                                                                      |
| Back links           | `admin/weights.astro:124`, `admin/history.astro:66`                                     | `href="/"`                                                               |
| Sign-in and sign-out | `signin.ts:30`, `signout.ts:15`                                                         | May stay on `/`; after sign-out the guard then sends the user to sign-in |
| Smoke                | `smoke.mjs:182`                                                                         | Anonymous `GET /` becomes 302 to `/auth/signin`, not 200                 |
| Smoke                | `smoke.mjs:411` (`clearSession`, `:176-179`)                                            | Same: its expected 200 becomes 302                                       |
| Smoke                | uploads and checks on `/dashboard` (`:183`, `:209-225`, `:279-426`)                     | Use `/`                                                                  |
| E2E                  | `seed.spec.ts:11-29`, `ranked-row-breakdown.spec.ts:29`, `weight-history.spec.ts:73-74` | Path `/` and new heading                                                 |
| Unit tests           | `upload.test.ts:9`, `log.test.ts`, `weights-load.test.ts`                               | Route strings, for consistency                                           |
| Docs                 | `README.md:173-174`, `context/foundation/test-stack.md:18`                              | Path `/`                                                                 |

Behaviour that changes with the guard: during an auth outage `/` answers "service unavailable" instead of rendering (`gate.ts:21-23`).

## Starter name

A case-insensitive search for `astro[ _-]?starter`, including `.claude/`, `.github/` and `supabase/`, found these.

**Remove or rename**

| Where                                     | Change                                                                                                                     |
| ----------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| `src/layouts/Layout.astro:10`             | default title "NOC Priority"                                                                                               |
| `src/components/Welcome.astro:23`         | goes with the file                                                                                                         |
| `src/lib/config-status.ts:16`             | docs link points at the starter's repo; use `https://github.com/grzehow/10xDevs#supabase-configuration` (check the anchor) |
| `README.md:1,5,26-27,216`                 | rewrite heading, intro, clone commands and the starter note                                                                |
| `README.md:110`                           | "The starter uses only Supabase Auth..."                                                                                   |
| `package.json:2`, `package-lock.json:2,8` | `noc-priority`                                                                                                             |
| `supabase/config.toml:5`                  | `project_id = "noc-priority"`; renames the local Supabase stack, so an existing local one would start fresh                |

`wrangler.jsonc:3` is already `noc-priority`, so the deployed Worker and its URL do not change.

**Recommended to keep**

- `.claude/skills/10x-*`: managed by the course CLI; hand edits conflict on the next sync (`AGENTS.md`, Tripwires). Here the name identifies a starter in a catalogue.
- `context/foundation/tech-stack.md:2,31`, `context/foundation/infrastructure.md:120,160`, `context/deployment/deploy-plan.md:45`, `context/changes/bootstrap-verification/verification.md`: records of what the project was built from or what happened.

## States

| State         | Now                         | Expected                        |
| ------------- | --------------------------- | ------------------------------- |
| default       | literals                    | tokens                          |
| hover         | buttons, link               | token-driven                    |
| focus-visible | none set                    | each control                    |
| disabled      | none                        | upload button while pending     |
| error         | `role="alert"`, literal red | `destructive` token             |
| empty         | form alone before an upload | decide whether a hint is needed |
| loading       | none                        | see C5                          |

A header-only file is rejected (`ranking.test.ts:79-99`), so an empty ranked list is not an expected state.

## Constraints

- `global.css:6-73`: tokens are light by default; the dark look comes from `bg-cosmic` (`:113-115`). Replacing literals alone would put light colours on a dark background. A `.dark` class on the view's wrapper should supply the dark values (inference, not rendered).
- UI copy is Polish (`AGENTS.md`, Conventions).
- The `data-*` attributes and `role="alert"` at `dashboard.astro:53-95` are used by tests; keep them.
- `scripts/smoke.mjs` also runs in CI, so route and smoke changes must land together. A merge to `master` deploys.

## Visual gate

The inspected `tests/` and `playwright.config.ts` contain no `toHaveScreenshot`. The gate can be a new screenshot assertion or a kitchen-sink page.

## Open Questions

Each has a recommended default.

1. **Old `/dashboard` URL:** redirect to `/` (recommended, keeps bookmarks working) or remove it (404)?
2. **Name exclusions:** keep the managed skill files and historical records (recommended)?
3. **Theme:** keep the dark look with `.dark` token values (recommended), or switch to light?
