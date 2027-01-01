import {
  type ElectronApplication,
  expect,
  type Locator,
  type Page,
  test,
} from "@playwright/test";
import { expectNoAccessibilityViolations } from "@repo/e2e/accessibility";

import { withApp } from "./launch-app.js";
import {
  APP_URL,
  connectedApp,
  EMAIL,
  insightsRow,
  reopenApp,
  sidebar,
} from "./server-screen.js";
import { NORTHWIND, TestServer, type TestServerScript } from "./test-server.js";

const ALERT: TestServerScript["insights"]["alerts"][number] = {
  subject: "conversations",
  bytes: 34_000_000_000,
  limit: 40_000_000_000,
  percent: 85,
  perMonth: 13_600_000_000,
  fullInDays: 13,
  since: "2026-12-01T09:00:00.000Z",
};

const READ_BY_A_MEMBER: TestServerScript = {
  ...NORTHWIND,
  features: ["insights"],
  insights: { ...NORTHWIND.insights, storageNumber: 1, alerts: [ALERT] },
};

const READ_BY_AN_ADMIN: TestServerScript = {
  ...READ_BY_A_MEMBER,
  accounts: [{ email: EMAIL, password: "correct-horse", role: "admin" }],
};

type Launch = {
  script: TestServerScript;
  first: (page: Page, app: ElectronApplication) => Promise<void>;
  relaunched?: (page: Page, app: ElectronApplication) => Promise<void>;
};

async function withServer({
  script,
  first,
  relaunched,
}: Launch): Promise<void> {
  const server = new TestServer(test.info().outputPath("test-server"));
  server.write(script);
  const userData = test.info().outputPath("user-data");
  await withApp(
    userData,
    async (app) => {
      const page = await connectedApp(app, "light");
      await page.getByRole("link", { name: "Back to app" }).click();
      await first(page, app);
    },
    { env: server.env },
  );
  if (relaunched !== undefined) {
    await withApp(
      userData,
      async (app) => {
        await relaunched(await reopenApp(app), app);
      },
      { env: server.env },
    );
  }
}

function memberBanner(page: Page): Locator {
  return page
    .getByRole("status")
    .filter({ hasText: "Northwind is running out of storage." });
}

function adminBanner(page: Page): Locator {
  return page
    .getByRole("status")
    .filter({ hasText: "Conversations are at 85% of their limit" });
}

function warningMark(within: Locator): Locator {
  return within.getByRole("img", { name: "Running out of storage" });
}

test("an admin finds the alert from the mark on Insights to the settings of the server, in both themes", async () => {
  await withServer({
    script: READ_BY_AN_ADMIN,
    first: async (page) => {
      await expect(memberBanner(page)).toBeVisible();
      const entry = insightsRow(page);
      await expect(warningMark(entry)).toBeVisible();
      await entry.click();

      const main = page.getByRole("main", { name: "Insights" });
      await expect(memberBanner(page)).toBeVisible();
      await main.getByRole("tab", { name: "Overview" }).click();
      const banner = adminBanner(page);
      await expect(banner).toContainText("(34 GB of 40 GB).");
      await expect(banner).toContainText(
        "At about 13.6 GB a month, they reach it in 13 days. Past it, the oldest are deleted to make room.",
      );
      await expect(memberBanner(page)).toHaveCount(0);
      const tab = main.getByRole("tab", { name: /^Storage/u });
      await expect(warningMark(tab)).toBeVisible();
      await expectNoAccessibilityViolations(page, { electron: true });
      await page.emulateMedia({ colorScheme: "dark" });
      await expect(page.locator("html")).toHaveClass(/\bdark\b/u);
      await expectNoAccessibilityViolations(page, { electron: true });

      await banner.getByRole("link", { name: "Open Server storage" }).click();

      await expect(page).toHaveURL(`${APP_URL}settings/server-storage`);
      await expect(
        page.getByRole("table", { name: "What the server keeps" }),
      ).toBeVisible();
      await expect(banner).toBeVisible();
      await expect(
        banner.getByRole("link", { name: "Open Server storage" }),
      ).toHaveCount(0);
      await expect(memberBanner(page)).toHaveCount(0);
      await expectNoAccessibilityViolations(page, { electron: true });
    },
  });
});

test("a member is asked to contact an admin, with no mark and no figure", async () => {
  await withServer({
    script: READ_BY_A_MEMBER,
    first: async (page) => {
      const banner = memberBanner(page);
      await expect(banner).toContainText(
        "Ask an admin of Northwind to sort it out.",
      );
      await expect(adminBanner(page)).toHaveCount(0);

      await expect(insightsRow(page)).toBeVisible();
      await expect(warningMark(sidebar(page))).toHaveCount(0);

      await banner.getByRole("button", { name: "Dismiss" }).click();
      await expect(banner).toHaveCount(0);
    },
  });
});

test("the banner of every member, once dismissed, stays so after a relaunch", async () => {
  await withServer({
    script: READ_BY_AN_ADMIN,
    first: async (page) => {
      await memberBanner(page).getByRole("button", { name: "Dismiss" }).click();
      await expect(memberBanner(page)).toHaveCount(0);
    },
    relaunched: async (page) => {
      await expect(warningMark(insightsRow(page))).toBeVisible();

      await expect(memberBanner(page)).toHaveCount(0);
    },
  });
});
