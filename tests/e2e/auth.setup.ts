import { test as setup } from "@playwright/test";
import { signInThroughUi } from "./helpers";

const authFile = "playwright/.auth/user.json";

setup("sign in once and save the session", async ({ page }) => {
  await signInThroughUi(page);
  await page.context().storageState({ path: authFile });
});
