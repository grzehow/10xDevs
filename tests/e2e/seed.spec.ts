// Seed test: the pattern every generated E2E test copies (role locators, self-contained, waits for state,
// risk-named). Written by /10x-e2e-setup.
// Risk: auth-gate-roundtrip. Not a numbered risk in context/foundation/test-plan.md (it has no browser-level risk);
// it covers only the UI side of risk #4 (authorization). API and RLS denial belong to test-plan phase 3.
import { test, expect } from "@playwright/test";
import { SIGN_IN_PATH, credentials, waitForHydration } from "./helpers";

// This risk IS the signed-out path, so opt out of the session the setup project saved.
test.use({ storageState: { cookies: [], origins: [] } });

test("signed-out visit to /dashboard is sent to sign-in, and signing in opens the dashboard", async ({ page }) => {
  const { username, password } = credentials();

  // Gate: a protected route does not render for a signed-out visitor.
  await page.goto("/dashboard");
  await page.waitForURL(`**${SIGN_IN_PATH}`);
  await expect(page.getByRole("heading", { name: "Zaloguj się" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Panel" })).toHaveCount(0);

  // Round trip: the real form signs in. It lands on "/", not back on /dashboard (the app doesn't do that yet).
  await waitForHydration(page);
  await page.getByLabel("E-mail").fill(username);
  await page.getByLabel("Hasło", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Zaloguj się" }).click();
  await expect(page.getByRole("button", { name: "Wyloguj się" })).toBeVisible();

  // The same session now passes the gate.
  await page.goto("/dashboard");
  await expect(page.getByRole("heading", { name: "Panel" })).toBeVisible();

  // Cleanup: nothing to clean up, no data is created. Deliberately no sign-out: it can revoke the shared
  // session saved for the other specs.
});
