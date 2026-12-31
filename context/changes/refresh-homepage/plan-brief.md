# Dashboard as the Home Page — Plan Brief

> Full plan: `context/changes/refresh-homepage/plan.md`
> Research: `context/changes/refresh-homepage/research.md`

## What & Why

Make the dashboard the home page, delete the starter's welcome page and remove the "Astro Starter" name. Today a successful sign-in lands on a page that asks you to sign in again.

## Starting Point

`/` is the starter's public page; the upload screen is at `/dashboard`, titled "Panel", with literal colours and hand-made controls.

## Desired End State

Signed in, `/` shows the upload screen headed "NOC Priority". Signed out, it sends you to sign-in. The page uses the app's tokens and shared components.

## Key Decisions Made

| Decision         | Choice                                          | Why                                            | Source          |
| ---------------- | ----------------------------------------------- | ---------------------------------------------- | --------------- |
| Home page        | Dashboard at `/`, welcome page deleted          | Removes a dead step after sign-in              | Research (user) |
| Title            | "NOC Priority", `lang="pl"`                     | The PRD's product name                         | Research        |
| Old `/dashboard` | 307 redirect to `/`                             | Bookmarks and open tabs keep working           | Research        |
| Name removal     | Except `.claude/skills/` and `context/` records | Managed files and history                      | Research        |
| Theme            | Dark, from `.dark` token values                 | Matches the other screens                      | Research        |
| Visual check     | One-off screenshots                             | No new code; CI runs no browser tests          | Plan            |
| Empty screen     | Hint naming the four columns in order           | Guards against swapping customers and services | Plan            |
| Guard            | Match the route, not the path prefix            | A `/` prefix would guard sign-in too           | Plan            |

## Scope

**In scope:** route move and guard, smoke and browser tests, name removal, tokens, shared components, states, screenshots, a token test and UI rule.

**Out of scope:** other screens' styling, scoring, roles, database, light theme.

## Architecture / Approach

`index.astro` takes over the dashboard's server logic; `dashboard.astro` shrinks to a redirect; the middleware protects the home route by its pattern.

## Phases at a Glance

| Phase                    | What it delivers                  | Key risk                                 |
| ------------------------ | --------------------------------- | ---------------------------------------- |
| 1. Route move            | Upload screen at `/`              | Guard mistake: sign-in loop or open page |
| 2. Name removal          | Project called NOC Priority       | Local Supabase stack starts fresh        |
| 3. Tokens and components | Consistent look                   | Contrast on the dark background          |
| 4. States and rule       | Pending, hint, focus, screenshots | Pending button stuck after going back    |

**Prerequisites:** `.env` and `.dev.vars`, test account credentials, and agreement that local smoke and browser runs write to the cloud database.
**Estimated effort:** four phases, one or two sessions.

## Open Risks & Assumptions

- A merge to `master` deploys; route and smoke changes must land together.
- `/` answers "service unavailable" during an auth outage, where it rendered before.

## Success Criteria (Summary)

- Sign-in leads straight to the upload screen.
- The starter name is gone from the app, README and config.
- The home page passes the colour check and works by keyboard.
