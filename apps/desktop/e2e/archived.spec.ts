import { expect, type Locator, type Page, test } from "@playwright/test";

import { withApp } from "./launch-app.js";
import { mockupTasks } from "./mockup-tasks.js";
import { APP_URL } from "./server-screen.js";

const MOCKUP_ARCHIVES = mockupTasks(5);
const TASK_VIEW = /\/tasks\/[0-9a-f-]{36}$/u;
const ARCHIVED_TASKS = [
  "Rate card export",
  "Fix login redirect loop",
  "Docs search with Algolia",
  "Webhook signature rotation",
  "Widget onboarding tour",
];
const ARCHIVED_SESSIONS = [
  "Benchmark against staging",
  "Try a CSS-only toggle",
];

function archivedList(page: Page): Locator {
  return page.getByRole("list", { name: "Archived" });
}

function searchField(page: Page): Locator {
  return page.getByRole("textbox", { name: "Search archived" });
}

function rows(page: Page): Locator {
  return archivedList(page)
    .getByRole("listitem")
    .filter({ hasNot: page.getByRole("heading") });
}

async function expectCentredInStage(message: Locator): Promise<void> {
  const stage = message.locator("xpath=ancestor::*[@data-slot='stage'][1]");
  const [messageBox, stageBox] = await Promise.all([
    message.boundingBox(),
    stage.boundingBox(),
  ]);
  if (messageBox === null || stageBox === null) {
    throw new Error("The message or its stage is not on screen.");
  }
  const messageMiddle = messageBox.y + messageBox.height / 2;
  const stageMiddle = stageBox.y + stageBox.height / 2;
  expect(Math.abs(messageMiddle - stageMiddle)).toBeLessThan(
    stageBox.height / 4,
  );
  expect(messageBox.y - stageBox.y).toBeGreaterThan(stageBox.height / 4);
}

test("the Archived page lists the archives, searches them by name, and keeps the search in the URL", async () => {
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await app.firstWindow();
      await expect(page).toHaveURL(TASK_VIEW);

      await page
        .getByRole("navigation", { name: "Main" })
        .getByRole("link", { name: "Archived" })
        .click();

      await expect(page).toHaveURL(`${APP_URL}archived`);
      await expect(page.getByRole("main", { name: "Archived" })).toBeVisible();
      await expect(
        archivedList(page).getByRole("heading", { name: "Archived tasks" }),
      ).toHaveText("Tasks 5");
      await expect(
        archivedList(page).getByRole("heading", { name: "Archived sessions" }),
      ).toHaveText("Sessions 2");
      await expect(rows(page)).toHaveCount(7);
      for (const [index, title] of [
        ...ARCHIVED_TASKS,
        ...ARCHIVED_SESSIONS,
      ].entries()) {
        await expect(rows(page).nth(index)).toContainText(title);
      }

      await searchField(page).pressSequentially("rate");

      await expect(page).toHaveURL(`${APP_URL}archived?aq=rate`);
      await expect(rows(page)).toHaveCount(2);
      await expect(rows(page).nth(0)).toContainText("Rate card export");
      await expect(rows(page).nth(1)).toContainText(
        "Benchmark against staging",
      );
      await expect(rows(page).nth(1)).toContainText(
        "in Rate limiting on the public API",
      );

      await searchField(page).fill("zzgl");

      await expect(
        page.getByText("Nothing archived matches “zzgl”"),
      ).toBeVisible();
      await expect(archivedList(page)).toHaveCount(0);
      await expectCentredInStage(
        page.getByText("Nothing archived matches “zzgl”"),
      );

      await searchField(page).press("Escape");

      await expect(page).toHaveURL(`${APP_URL}archived`);
      await expect(searchField(page)).toHaveValue("");
      await expect(rows(page)).toHaveCount(7);

      await page.goto(`${APP_URL}archived?aq=rate`);

      await expect(searchField(page)).toHaveValue("rate");
      await expect(rows(page)).toHaveCount(2);
    },
    { seed: MOCKUP_ARCHIVES },
  );
});
