import { expect, test } from "@playwright/test";

for (const path of ["/", "/insights", "/insights?tab=storage"]) {
  test(`the app follows the system colour scheme at ${path}`, async ({
    page,
  }) => {
    await page.emulateMedia({ colorScheme: "dark" });
    await page.goto(path);
    const root = page.locator("html");
    await expect(root).toHaveClass(/\bdark\b/);

    await page.emulateMedia({ colorScheme: "light" });
    await expect(root).not.toHaveClass(/\bdark\b/);
  });
}
