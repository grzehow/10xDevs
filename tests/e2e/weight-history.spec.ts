// risk: weight-change-history (slug, not in context/foundation/test-plan.md, which has no browser-level risk).
//   PRD US-03 / FR-010: a save shows up in the admin's history with what changed and from which account, and the
//   operator cannot open the history. Covers the path a user clicks: save, follow the link, read the newest entry.
// seed: tests/e2e/seed.spec.ts
//
// The admin test WRITES to the database the app points at (locally: the cloud project). It puts the weight back, but the
// two history rows stay. A run killed before the clean-up leaves the service multiplier changed.
// Never run it twice at once against one database (--repeat-each, two machines) or alongside smoke: the runs can restore
// each other's values. After an aborted or overlapping run, check the weights screen.
import { test, expect, type Page } from "@playwright/test";
import { adminCredentials, signInThroughUi } from "./helpers";

const SERVICE_LABEL = "Mnożnik za każdą usługę";

/** A history entry is a list item holding the list of its changes. Newest first. */
const entries = (page: Page) => page.getByRole("listitem").filter({ has: page.getByRole("list") });

async function saveServiceWeight(page: Page, value: string) {
  await page.goto("/admin/weights");
  await page.getByLabel(SERVICE_LABEL).fill(value);
  await page.getByRole("button", { name: "Zapisz" }).click();
  await expect(page.getByRole("status")).toHaveText("Zapisano wagi.");
}

test.describe("admin", () => {
  // A separate, empty session: the shared one saved by the setup project belongs to the operator.
  test.use({ storageState: { cookies: [], origins: [] } });

  /** The value to put back, set only once it has been read and before anything is written. */
  let original: string | null = null;

  // A hook rather than a `finally`: it still runs, with its own timeout, when the test fails or times out.
  // No sign-out: it can revoke sessions other specs rely on.
  test.afterEach(async ({ page }) => {
    if (original === null) return;
    await saveServiceWeight(page, original);
    await expect(page.getByLabel(SERVICE_LABEL)).toHaveValue(original);
    original = null;
  });

  test("a saved weight appears as the newest entry in the history", async ({ page }) => {
    await signInThroughUi(page, adminCredentials());

    // What is newest before the save, so that an identical entry left by an earlier run cannot pass the test.
    await page.goto("/admin/history");
    await expect(page.getByRole("heading", { name: "Historia zmian wag" })).toBeVisible();
    const previous = (await entries(page).count()) > 0 ? await entries(page).first().innerText() : "";

    await page.goto("/admin/weights");
    const before = await page.getByLabel(SERVICE_LABEL).inputValue();
    expect(before, "the current multiplier is shown").toMatch(/^\d+(,\d{1,2})?$/);
    const current = Number(before.replace(",", "."));
    // 1000 is the highest value the database accepts.
    const next = current + 1 > 1000 ? current - 1 : current + 1;
    const after = String(Math.round(next * 100) / 100).replace(".", ",");

    original = before;
    await saveServiceWeight(page, after);
    await page.getByRole("link", { name: "Historia zmian" }).click();

    const newest = entries(page).first();
    await expect(newest).not.toHaveText(previous, { useInnerText: true });
    await expect(newest).toContainText("Konto administracyjne");
    await expect(newest.getByRole("listitem")).toHaveCount(1);
    await expect(newest.getByRole("listitem")).toContainText(SERVICE_LABEL);
    await expect(newest.getByRole("listitem")).toContainText(`${before} → ${after}`);
  });
});

test("the operator is sent from the history to the dashboard", async ({ page }) => {
  await page.goto("/admin/history");

  await expect(page).toHaveURL(/\/dashboard$/);
  await expect(page.getByRole("heading", { name: "Panel" })).toBeVisible();
});
