import { expect, type Page } from "@playwright/test";

export const SIGN_IN_PATH = "/auth/signin";

/** Test-user credentials from the gitignored .env (see context/foundation/test-stack.md, ## E2E). */
export function credentials() {
  const username = process.env.E2E_USERNAME;
  const password = process.env.E2E_PASSWORD;
  if (!username || !password) {
    throw new Error("Set E2E_USERNAME and E2E_PASSWORD in .env (see context/foundation/test-stack.md, ## E2E)");
  }
  return { username, password };
}

/** The admin account, for specs that need the weights or history screens. */
export function adminCredentials() {
  const username = process.env.E2E_ADMIN_USERNAME;
  const password = process.env.E2E_ADMIN_PASSWORD;
  if (!username || !password) {
    throw new Error(
      "Set E2E_ADMIN_USERNAME and E2E_ADMIN_PASSWORD in .env (see context/foundation/test-stack.md, ## E2E)",
    );
  }
  return { username, password };
}

/**
 * Wait until every Astro island has hydrated. The sign-in form is a React island: input typed before
 * hydration is lost, and its validation then blocks the submit. Kept in one place because it is a DOM query.
 */
export async function waitForHydration(page: Page) {
  await page.waitForFunction(() => !document.querySelector("astro-island[ssr]"));
}

/** Sign in through the real form. Lands on "/" (the app does not return to the page that sent you here). */
export async function signInThroughUi(page: Page, { username, password } = credentials()) {
  await page.goto(SIGN_IN_PATH);
  await waitForHydration(page);
  await page.getByLabel("E-mail").fill(username);
  await page.getByLabel("Hasło", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Zaloguj się" }).click();
  // A state only a signed-in user reaches: the top bar swaps "Zaloguj się" for "Wyloguj się".
  await expect(page.getByRole("button", { name: "Wyloguj się" })).toBeVisible();
}
