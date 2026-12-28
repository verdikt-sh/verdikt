import { expect, type Locator, type Page, test } from "@playwright/test";
import { expectNoAccessibilityViolations } from "@repo/e2e/accessibility";

import { type LaunchOptions, withApp } from "./launch-app.js";
import { DAY_MS, type SeedCostInput } from "./seed-costs.js";
import { insightsRow } from "./server-screen.js";

const PRICING = "0193f5a0-7c1e-7a00-8000-0000000000a1";
const WIDGET = "0193f5a0-7c1e-7a00-8000-0000000000a2";
const DRAFTING = "0193f5a0-7c1e-7a00-8000-0000000000b1";
const REVIEWING = "0193f5a0-7c1e-7a00-8000-0000000000b2";
const UNREAD = "0193f5a0-7c1e-7a00-8000-0000000000b4";
const STYLING = "0193f5a0-7c1e-7a00-8000-0000000000b3";

const FEATURE = { flow: "feature", attempt: 0 };

const SPENT: readonly SeedCostInput[] = [
  {
    taskId: PRICING,
    sessionId: DRAFTING,
    usd: 4,
    step: { ...FEATURE, name: "implement", seq: 0 },
    skill: "tdd",
  },
  {
    taskId: PRICING,
    sessionId: REVIEWING,
    usd: 1,
    step: { ...FEATURE, name: "review", seq: 1 },
    skill: "code-review",
  },
  {
    taskId: WIDGET,
    sessionId: STYLING,
    usd: 2.5,
    agent: "codex",
    model: "gpt-5.6",
    at: new Date(Date.now() - 3 * DAY_MS),
  },
];

const WORK: LaunchOptions = {
  seed: [
    { id: PRICING, title: "Pricing page" },
    { id: WIDGET, title: "Widget dark mode" },
  ],
  costs: { spent: SPENT },
};

function main(page: Page): Locator {
  return page.getByRole("main", { name: "Insights" });
}

function row(page: Page, name: string): Locator {
  return main(page)
    .getByRole("row")
    .filter({
      has: page.getByRole("button", { name: `Show only ${name}`, exact: true }),
    });
}

function total(page: Page): Locator {
  return main(page).getByRole("group", { name: "Total" });
}

async function choosePeriod(page: Page, name: string): Promise<void> {
  await main(page).getByRole("button", { name: /^Date/u }).click();
  await page
    .getByRole("group", { name: "Periods" })
    .getByRole("button", { name })
    .click();
}

async function choose(
  page: Page,
  { picker, option }: { picker: RegExp; option: string },
): Promise<void> {
  await main(page).getByRole("button", { name: picker }).click();
  await page.getByRole("option", { name: option, exact: true }).click();
}

async function openCosts(page: Page): Promise<void> {
  await insightsRow(page).click();
  await choosePeriod(page, "All time");
  await expect(total(page)).toContainText("$7.50");
}

test("a person reads what their work cost, unfolds a task, opens it, and finds the same rows on the way back", async () => {
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await app.firstWindow();
      await openCosts(page);
      await expect(main(page).getByRole("tab")).toHaveCount(0);
      await expect(row(page, "Pricing page")).toContainText("$5.00");
      await expect(row(page, "Widget dark mode")).toContainText("$2.50");

      await choose(page, { picker: /^then/u, option: "Skill" });
      await row(page, "Pricing page")
        .getByRole("button", { name: "Details of Pricing page" })
        .click();
      await expect(row(page, "tdd")).toContainText("$4.00");
      await row(page, "tdd")
        .getByRole("button", { name: "Details of tdd" })
        .click();
      await expect(row(page, "implement")).toContainText("$4.00");
      for (const scheme of ["light", "dark"] as const) {
        await page.emulateMedia({ colorScheme: scheme });
        await expectNoAccessibilityViolations(page, { electron: true });
      }

      await row(page, "Pricing page")
        .getByRole("link", { name: "Pricing page", exact: true })
        .click();
      await expect(page).toHaveURL(new RegExp(`/tasks/${PRICING}`, "u"));
      await page.goBack();
      await expect(row(page, "implement")).toContainText("$4.00");
      await expect(row(page, "tdd")).toContainText("$4.00");
    },
    WORK,
  );
});

test("the dates and the filters keep part of the costs, and stay in the address", async () => {
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await app.firstWindow();
      await openCosts(page);

      await choosePeriod(page, "Last 7 days");
      await expect(total(page)).toContainText("$7.50");
      const bars = main(page).getByRole("list", { name: "Cost by day" });
      await bars.getByRole("button", { name: /\$2\.50$/u }).click();
      await expect(total(page)).toContainText("$2.50");
      await expect(row(page, "Pricing page")).toHaveCount(0);
      await expect(page).toHaveURL(/date=custom/u);

      await choosePeriod(page, "All time");
      await main(page).getByRole("button", { name: "Filter" }).click();
      await page.getByRole("option", { name: "Agent", exact: true }).click();
      await page.getByRole("option", { name: /^Claude/u }).click();
      await page.keyboard.press("Escape");
      await expect(total(page)).toContainText("$5.00");
      await expect(row(page, "Widget dark mode")).toHaveCount(0);

      await row(page, "Pricing page").hover();
      await row(page, "Pricing page")
        .getByRole("button", { name: "Show only Pricing page" })
        .click();
      await expect(
        main(page).getByRole("list", { name: "Filters" }),
      ).toContainText("Pricing page");

      await main(page)
        .getByRole("button", { name: /^Remove the filter Task/u })
        .click();
      await expect(total(page)).toContainText("$7.50");
    },
    WORK,
  );
});

test("a task gets a label from its row, its costs add up under it, and follow it once it is renamed", async () => {
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await app.firstWindow();
      await openCosts(page);

      await row(page, "Pricing page").click({ button: "right" });
      await page.getByRole("menuitem", { name: "Add a label" }).click();
      const picker = page.getByRole("dialog", { name: "Labels of the task" });
      await expect(picker.getByRole("combobox")).toBeFocused();
      await page.keyboard.type("client=acme");
      await page.keyboard.press("Enter");
      await expect(picker).toBeHidden();

      await choose(page, { picker: /^Group by/u, option: "Client" });
      await expect(row(page, "acme")).toContainText("$5.00");
      await expect(row(page, "Without client")).toContainText("$2.50");
      await expect(total(page)).toContainText("$7.50");

      await row(page, "acme").click({ button: "right" });
      await page.getByRole("menuitem", { name: "Rename…" }).click();
      const rename = page.getByRole("dialog", { name: "Rename client=acme" });
      await expect(rename.getByRole("textbox")).toBeFocused();
      await page.keyboard.type("nova");
      await page.keyboard.press("Enter");
      await expect(rename).toBeHidden();
      await expect(row(page, "nova")).toContainText("$5.00");
      await expect(row(page, "acme")).toHaveCount(0);

      await page.getByRole("button", { name: "Undo" }).click();
      await expect(row(page, "acme")).toContainText("$5.00");
    },
    WORK,
  );
});

test("the work that could not be counted is said beside the total, with its task and why", async () => {
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await app.firstWindow();
      await openCosts(page);

      await main(page)
        .getByRole("button", { name: "1 session is missing from the total" })
        .click();
      const missing = page
        .getByRole("dialog")
        .filter({ hasText: "Widget dark mode" });
      await expect(missing).toBeVisible();
      await expectNoAccessibilityViolations(page, { electron: true });
      await missing.getByRole("link", { name: "Widget dark mode" }).click();
      await expect(page).toHaveURL(new RegExp(`/tasks/${WIDGET}`, "u"));
    },
    {
      ...WORK,
      costs: {
        spent: SPENT,
        gaps: [
          {
            taskId: WIDGET,
            sessionId: UNREAD,
            from: new Date(Date.now() - 2 * DAY_MS),
            to: new Date(Date.now() - 2 * DAY_MS + 60_000),
          },
        ],
      },
    },
  );
});

test("a row of an archived task opens it read-only, with its labels and its amounts, and Restore brings it back", async () => {
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await app.firstWindow();
      await openCosts(page);
      await row(page, "Pricing page").click({ button: "right" });
      await page.getByRole("menuitem", { name: "Add a label" }).click();
      const picker = page.getByRole("dialog", { name: "Labels of the task" });
      await expect(picker.getByRole("combobox")).toBeFocused();
      await page.keyboard.type("client=acme");
      await page.keyboard.press("Enter");
      await expect(picker).toBeHidden();

      await row(page, "Pricing page")
        .getByRole("link", { name: "Pricing page", exact: true })
        .click();
      const archived = page.getByRole("main", { name: "Archived task" });
      await expect(page).toHaveURL(
        new RegExp(`/archived/tasks/${PRICING}`, "u"),
      );
      const details = archived.getByRole("region", { name: "Details" });
      await expect(details).toContainText("acme");
      await expect(details).toContainText("$5.00");
      await expect(details.getByRole("button")).toHaveCount(0);

      await page.getByRole("link", { name: "Archived" }).first().click();
      const list = page.getByRole("list", { name: "Archived" });
      await expect(
        list.getByRole("listitem").filter({ hasText: "Pricing page" }),
      ).toContainText("acme");

      await list.getByRole("link", { name: "Pricing page" }).click();
      await page.getByRole("button", { name: "Restore" }).click();
      await expect(page).toHaveURL(new RegExp(`/tasks/${PRICING}`, "u"));
      await expect(archived).toBeHidden();
    },
    {
      seed: [
        { id: PRICING, title: "Pricing page", archivedAt: new Date() },
        { id: WIDGET, title: "Widget dark mode" },
      ],
      costs: { spent: SPENT },
    },
  );
});
