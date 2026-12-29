// risk: ranked-row-breakdown (slug, not in context/foundation/test-plan.md, which has no browser-level risk).
//   AGENTS.md domain rule: every ranked row shows its score; expanding it shows all three score components,
//   and the collapsed list stays terse (rank, id, score). `<details>` state exists only in the rendered UI.
//   Also guards the transposed-columns risk (#3) at render level: customers and services must reach their own line.
// seed: tests/e2e/seed.spec.ts
import { test, expect, type Locator } from "@playwright/test";

// Weights are editable rows in the database, so no score is hard-coded here. The oracle is the CSV itself:
// the counts below are what each line must show, and each line's product and the total must add up.
// Customers (4) and services (7) differ, so a transposed read shows up as "7 ×" on the customers line.
const CSV = [
  "ticket_id,severity,number_of_customers,number_of_services",
  "T-SMALL,warning,1,2",
  "T-BIG,critical,4,7",
].join("\n");

/** "1 234,5" (pl-PL, as rendered) -> 1234.5 */
const num = (text: string) => Number(text.replace(/\s/g, "").replace(",", "."));

/** "Klienci: 4 × 3,0 = 12,0" -> { count: 4, weight: 3, points: 12 } */
async function readLine(line: Locator) {
  const match = /(\d+) × ([\d\s]+(?:,\d+)?) =\s*([\d\s]+(?:,\d+)?)$/.exec((await line.innerText()).trim());
  expect(match, "breakdown line has the form '<count> × <weight> = <points>'").not.toBeNull();
  const [, count = "", weight = "", points = ""] = match ?? [];
  return { count: Number(count), weight: num(weight), points: num(points) };
}

test("ranked list shows rank, id and score, and expanding a row shows its three score components", async ({ page }) => {
  await page.goto("/dashboard");

  // Upload through the real form. Nothing is persisted (tickets are never stored), so there is nothing to clean up.
  await page.getByLabel("Wgraj plik CSV").setInputFiles({
    name: "tickets.csv",
    mimeType: "text/csv",
    buffer: Buffer.from(CSV),
  });
  await page.getByRole("button", { name: "Uszereguj" }).click();

  // The collapsed list is terse: rank, id and score only, and the highest score comes first.
  const rows = page.getByRole("listitem").filter({ has: page.getByText(/^T-(BIG|SMALL)$/) });
  await expect(rows).toHaveCount(2);
  const big = rows.filter({ has: page.getByText("T-BIG", { exact: true }) });
  const small = rows.filter({ has: page.getByText("T-SMALL", { exact: true }) });
  await expect(rows.first()).toContainText("T-BIG");
  await expect(big.getByText("1.", { exact: true })).toBeVisible();
  await expect(small.getByText("2.", { exact: true })).toBeVisible();
  await expect(big.getByText(/^Klienci:/)).toBeHidden();
  await expect(big.getByText(/^Usługi:/)).toBeHidden();

  // Expanding a row reveals all three components.
  await big.getByText("T-BIG", { exact: true }).click();
  const severity = big.getByText(/^Krytyczność:/);
  const customers = big.getByText(/^Klienci:/);
  const services = big.getByText(/^Usługi:/);
  await expect(severity).toBeVisible();
  await expect(customers).toBeVisible();
  await expect(services).toBeVisible();

  // Each line carries its own count from the CSV (customers 4, services 7, never swapped) ...
  await expect(severity).toContainText("critical");
  const c = await readLine(customers);
  const s = await readLine(services);
  expect(c.count).toBe(4);
  expect(s.count).toBe(7);
  // ... each product is count x weight ...
  expect(c.points).toBeCloseTo(c.count * c.weight, 2);
  expect(s.points).toBeCloseTo(s.count * s.weight, 2);
  // ... and the score on the row is the sum of the three components.
  const severityPoints = num((await severity.innerText()).split("=").pop() ?? "");
  const score = num(await big.getByText(/^\d[\d\s]*,\d+$/).innerText());
  expect(score).toBeCloseTo(severityPoints + c.points + s.points, 2);

  // Collapsing hides them again, and the other row was never opened.
  await big.getByText("T-BIG", { exact: true }).click();
  await expect(customers).toBeHidden();
  await expect(small.getByText(/^Klienci:/)).toBeHidden();
});
