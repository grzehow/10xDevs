# Dashboard as the Home Page Implementation Plan

## Overview

The dashboard becomes the home page at `/`, titled "NOC Priority". The welcome page and the "Astro Starter" name go. The page is then rebuilt on the existing design tokens and shared components.

## Current State Analysis

- `/` is public and renders the starter's `Welcome.astro`; a successful sign-in lands there (`src/pages/api/auth/signin.ts:30`) and sees "Sign In" again.
- The work screen is `src/pages/dashboard.astro` at `/dashboard`, titled "Panel", styled with literal colours (13 matching lines).
- `src/middleware.ts:7,24` guards routes with `startsWith`.
- Tokens exist in `src/styles/global.css:6-111`; `ui/button.tsx` exists but the page does not use it.

## Desired End State

A signed-in user opens `/` and sees the upload screen under the heading "NOC Priority". An anonymous visitor to `/` goes to sign-in. `/dashboard` redirects to `/`. A search for the starter name finds it only in `.claude/skills/` and `context/` records. The page takes its colours from tokens and its controls from `src/components/ui/`.

### Key Discoveries:

- Adding `"/"` to the prefix list would also guard `/auth/signin` and loop (`src/middleware.ts:24`).
- `.dark` defines the dark token values (`global.css:41-73`) and nothing in `src/` applies it.
- CI waits for the server with `curl -sf` on `/` (`.github/workflows/ci.yml`); a 302 still counts as success.
- CI runs the smoke script but not the Playwright tests.
- `wrangler.jsonc:3` is already `noc-priority`, so the Worker and its URL do not change.

## What We're NOT Doing

- Restyling sign-in, the admin screens or `Banner.astro`.
- Renaming the starter in `.claude/skills/` (managed by the course CLI) or in `context/` records.
- Changing scoring, CSV parsing, roles or the database.
- A light theme, a theme switch, a screenshot-baseline test or a kitchen-sink page.
- Removing `ui/LibBadge.astro`.

## Implementation Approach

Move the route first and prove it with smoke and browser tests while the markup is unchanged apart from the title. Then rename, restyle, and finish the states.

## Critical Implementation Details

- **Guard:** decide protection for the home page from the matched route (`context.routePattern === "/"`), not the request path, so variants such as `//` cannot reach it unguarded.
- **Running smoke or Playwright locally** uses the cloud database: the admin steps change weights, restore them and leave history rows. Never run the two at once.

## Phase 1: Move the dashboard to `/`

### Overview

The route, the guard and each thing that depends on them change together.

### Changes Required:

#### 1. Pages

**File**: `src/pages/index.astro`, `src/pages/dashboard.astro`, `src/components/Welcome.astro`, `src/components/Topbar.astro`

**Intent**: Move the dashboard's frontmatter and markup into `index.astro`; delete the welcome page and top bar. Keep `/dashboard` working for bookmarks and open tabs.

**Contract**: `index.astro` handles GET and the multipart POST; heading and `<title>` are "NOC Priority"; the `readWeights` route label is `/`. `dashboard.astro` only returns a 307 redirect to `/`. The `data-*` attributes and `role="alert"` stay.

#### 2. Guard and links

**File**: `src/middleware.ts`, `src/lib/gate.ts`, `src/pages/admin/weights.astro`, `src/pages/admin/history.astro`

**Intent**: Protect the home page and point each `/dashboard` reference at it.

**Contract**: home is protected by route pattern; `PROTECTED_ROUTES` no longer needs `/dashboard`; the non-admin redirect target is `/`. Link text "Wróć do panelu" becomes "Wróć do strony głównej".

#### 3. Tests, smoke and docs

**File**: `src/lib/{gate,upload,log,weights-load}.test.ts`, `scripts/smoke.mjs`, `tests/e2e/{seed,ranked-row-breakdown,weight-history}.spec.ts`, `tests/e2e/helpers.ts`, `README.md`, `AGENTS.md`, `context/foundation/test-stack.md`

**Intent**: Update paths, the "Panel" heading and the guard description.

**Contract**: smoke expects anonymous `GET /` as 302 to `/auth/signin` (including the `clearSession` step), `GET /dashboard` as 307 to `/`, and gains a step asserting that anonymous `//`, `/index` and an anonymous POST to `/` return no upload form.

### Success Criteria:

#### Automated Verification:

- Lint, unit tests, `astro check` and build pass (`/verify`)
- Smoke script passes
- Playwright suite passes

#### Manual Verification:

- Signing in lands on the upload screen; signing out returns to sign-in

---

## Phase 2: Remove the starter name

### Overview

Replace the name everywhere the project presents itself.

### Changes Required:

#### 1. App metadata

**File**: `src/layouts/Layout.astro`, `src/lib/config-status.ts`

**Intent**: Name the product and point the help link at this repository.

**Contract**: default title "NOC Priority"; `lang="pl"`; docs URL `https://github.com/grzehow/10xDevs#supabase-configuration`, with the anchor checked against the README heading.

#### 2. Package, Supabase and README

**File**: `package.json`, `package-lock.json`, `supabase/config.toml`, `README.md`, `public/template.png`

**Intent**: Rename the project and replace the starter's introduction with a short NOC Priority one.

**Contract**: package name and `project_id` are `noc-priority`; clone commands use `grzehow/10xDevs`; the starter note near the smoke section and the "The starter uses" sentence are reworded; the template image and its reference are removed if the image shows the starter.

### Success Criteria:

#### Automated Verification:

- `git grep -iE "astro[ _-]?starter" -- . ":!.claude" ":!context"` returns nothing
- Lint, unit tests, `astro check` and build pass

#### Manual Verification:

- Browser tab titles show "NOC Priority" on the home page
- README reads as this project's own

---

## Phase 3: Tokens and shared components

### Overview

The home page reads the dark token values and uses shared controls.

### Changes Required:

#### 1. Components

**File**: `src/components/ui/card.tsx`, `src/components/ui/input.tsx`

**Intent**: Add the two primitives through `npx shadcn@latest add card input`.

**Contract**: rendered server-side without a `client:` directive. Run with `NODE_ENV` unset so dev dependencies are not dropped.

#### 2. Home page

**File**: `src/pages/index.astro`

**Intent**: Replace literal colours and hand-made controls.

**Contract**: the wrapper keeps `bg-cosmic` and adds `dark` and `text-foreground`; the panel is `Card`, the file field `Input`, the buttons `Button`, the weights link styled with `buttonVariants`. Only token colour classes. The `▸` marker and row layout stay.

### Success Criteria:

#### Automated Verification:

- The hardcoded-value scan finds nothing in `src/pages/index.astro`
- Lint, unit tests, `astro check` and build pass
- Playwright suite passes

#### Manual Verification:

- The page keeps a dark look and the text is readable

---

## Phase 4: States, screenshots and guard rule

### Overview

Finish the missing states, capture them, and keep the next change on the contract.

### Changes Required:

#### 1. States

**File**: `src/pages/index.astro`

**Intent**: Add the pending state and the column hint; restyle the error.

**Contract**:

| State             | Result                                                                                                              |
| ----------------- | ------------------------------------------------------------------------------------------------------------------- |
| default, hover    | from tokens and shared components                                                                                   |
| focus-visible     | ring on the file field, buttons, link and each row `summary`                                                        |
| disabled, loading | on submit a small page script disables the button, shows "Przetwarzanie…" and sets `aria-busy`; reset on `pageshow` |
| error             | `text-destructive` with an icon, `role="alert"` kept                                                                |
| empty             | hint: "Kolumny w tej kolejności: ticket_id, severity, number_of_customers, number_of_services"                      |

#### 2. Screenshots

**File**: `context/changes/refresh-homepage/screenshots/`

**Intent**: One-off captures with `playwright-cli` for review.

**Contract**: default, hover, focus, pending, error and ranked states at desktop and one phone width, using made-up ticket ids and no account emails.

#### 3. Guard

**File**: `src/lib/ui-tokens.test.ts`, `AGENTS.md`

**Intent**: Make literal colours on the home page fail a check, and tell agents where tokens and components live.

**Contract**: the test reads `src/pages/index.astro` and fails on palette classes, colour functions, hex values or arbitrary pixel values. The `AGENTS.md` UI rule sits outside the `10x-cli` block.

### Success Criteria:

#### Automated Verification:

- The token test passes and fails when a palette class is added
- Lint, unit tests, `astro check` and build pass
- Playwright suite passes
- Screenshots exist for the listed states at both widths

#### Manual Verification:

- Screenshots approved
- Keyboard-only use can upload a file and expand a row

---

## Testing Strategy

### Unit Tests:

- Gate redirect target; token guard on the home page.

### Integration Tests:

- Smoke: anonymous and signed-in `/`, path variants, `/dashboard` redirect, uploads.
- Playwright: sign-in round trip, row breakdown, operator kept out of history.

### Manual Testing Steps:

1. Sign in and confirm the upload screen appears.
2. Upload a valid and an invalid file.
3. Open `/dashboard` from a bookmark.

## Performance Considerations

None: one server-rendered page and a few lines of script.

## Migration Notes

A merge to `master` deploys. During an auth outage `/` now answers "service unavailable". The new `project_id` starts a fresh local Supabase stack for anyone who had one. Rollback is a revert.

## References

- Research: `context/changes/refresh-homepage/research.md`
- Guard: `src/middleware.ts:23-26`, `src/lib/gate.ts:19-27`

## Progress

> Convention: `- [ ]` pending, `- [x]` done. Append ` — <commit sha>` when a step lands. Do not rename step titles.

### Phase 1: Move the dashboard to `/`

#### Automated

- [x] 1.1 Lint, unit tests, `astro check` and build pass (`/verify`) — 636f01d
- [x] 1.2 Smoke script passes — 636f01d
- [x] 1.3 Playwright suite passes — 636f01d

#### Manual

- [x] 1.4 Signing in lands on the upload screen; signing out returns to sign-in — 636f01d

### Phase 2: Remove the starter name

#### Automated

- [x] 2.1 `git grep -iE "astro[ _-]?starter" -- . ":!.claude" ":!context"` returns nothing — ef3cdbb
- [x] 2.2 Lint, unit tests, `astro check` and build pass — ef3cdbb

#### Manual

- [x] 2.3 Browser tab titles show "NOC Priority" on the home page — ef3cdbb
- [x] 2.4 README reads as this project's own — ef3cdbb

### Phase 3: Tokens and shared components

#### Automated

- [x] 3.1 The hardcoded-value scan finds nothing in `src/pages/index.astro` — 756a62e
- [x] 3.2 Lint, unit tests, `astro check` and build pass — 756a62e
- [x] 3.3 Playwright suite passes — 756a62e

#### Manual

- [x] 3.4 The page keeps a dark look and the text is readable — 756a62e

### Phase 4: States, screenshots and guard rule

#### Automated

- [x] 4.1 The token test passes and fails when a palette class is added — b5ab661
- [x] 4.2 Lint, unit tests, `astro check` and build pass — b5ab661
- [x] 4.3 Playwright suite passes — b5ab661
- [x] 4.4 Screenshots exist for the listed states at both widths — b5ab661

#### Manual

- [x] 4.5 Screenshots approved — b5ab661
- [x] 4.6 Keyboard-only use can upload a file and expand a row — b5ab661
