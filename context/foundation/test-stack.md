# Test stack

## E2E

<!-- Written by /10x-e2e-setup. Re-run it to change this section; other skills only read it. -->

- runner: Playwright Test, @playwright/test 1.66.1
- config: playwright.config.ts
- single-spec command: npx playwright test tests/e2e/seed.spec.ts
- full-suite command: npx playwright test
- base URL: http://localhost:4321
- port: 4321 (detected from the `astro preview` default; astro.config.mjs sets no port, and the CI smoke job uses 4321 too; detected default 4321, override with E2E_PORT)
- web server command: npm run build && npm run preview -- --port $E2E_PORT; reuseExistingServer outside CI
- auth setup project: setup (tests/e2e/auth.setup.ts), credentials from E2E_USERNAME / E2E_PASSWORD in .env (must be the operator account)
- admin credentials: E2E_ADMIN_USERNAME / E2E_ADMIN_PASSWORD in .env, used by tests/e2e/weight-history.spec.ts, which signs in with its own session
- data written: weight-history.spec.ts changes the service multiplier and puts it back, leaving two history rows in the database the app points at; a run killed before the clean-up leaves the multiplier changed. Never run it twice at once against one database (--repeat-each, two machines) or alongside smoke; after an aborted or overlapping run, check the weights screen
- storageState: playwright/.auth/user.json (gitignored)
- seed: tests/e2e/seed.spec.ts — protects auth-gate-roundtrip (a signed-out visit to /dashboard is sent to /auth/signin, and signing in with the real form opens /dashboard)
- browser CLI: playwright-cli, command skill at .claude/skills/playwright-cli/SKILL.md
- updated: 2026-12-30
