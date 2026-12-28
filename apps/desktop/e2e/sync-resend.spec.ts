import {
  type ElectronApplication,
  expect,
  type Locator,
  type Page,
  test,
} from "@playwright/test";
import { expectNoAccessibilityViolations } from "@repo/e2e/accessibility";

import { withApp } from "./launch-app.js";
import { NEW_TASK_URL } from "./new-task-screen.js";
import {
  comeToTheFront,
  connectedApp,
  openOrganization,
} from "./server-screen.js";
import { leaveSettings, syncStatus } from "./sync-screen.js";
import { NORTHWIND, TestServer, type TestServerScript } from "./test-server.js";
import {
  NOTHING_TO_SEND,
  sendingAgainAt,
  TestSync,
  type TestSyncScript,
  uploadAt,
} from "./test-sync.js";

const STARTED = sendingAgainAt({ sent: 0, total: 65 }, { sent: 0, total: 236 });
const HALFWAY = sendingAgainAt(
  { sent: 25, total: 65 },
  { sent: 90, total: 236 },
);
const SENT = sendingAgainAt({ sent: 65, total: 65 }, { sent: 236, total: 236 });
const ORG_ID = "0193f5a0-7c1e-7a00-8000-000000000001";
const WHY =
  "Its server was restored from a backup, so this device sends it what it holds.";
const COLLEAGUES = "may be missing until they open Verdikt.";
const LONG_NAME =
  "Northwind Traders International Logistics and Warehousing Cooperative";
const NARROW = { width: 360, height: 740 };

type Scripts = { server: TestServer; sync: TestSync };

function resendCard(page: Page): Locator {
  return page.getByRole("status", { name: "Uploading" });
}

function toast(page: Page, text: string): Locator {
  return page
    .getByRole("region", { name: "Notifications" })
    .getByRole("listitem")
    .filter({ hasText: text });
}

function restored(): TestSyncScript {
  return {
    ...NOTHING_TO_SEND,
    restored: { orgId: ORG_ID, at: new Date().toISOString() },
  };
}

function restoredCard(page: Page): Locator {
  return page.getByRole("note", { name: /was restored from a backup$/ });
}

async function capture(page: Page, name: string): Promise<void> {
  await page.screenshot({ path: test.info().outputPath(`${name}.png`) });
}

async function withScripts(
  { organisation }: Pick<TestServerScript, "organisation">,
  use: (app: ElectronApplication, scripts: Scripts) => Promise<void>,
): Promise<void> {
  const server = new TestServer(test.info().outputPath("test-server"));
  const sync = new TestSync(test.info().outputPath("test-sync"));
  server.write({ ...NORTHWIND, organisation });
  sync.write(NOTHING_TO_SEND);
  await withApp(
    test.info().outputPath("user-data"),
    (app) => use(app, { server, sync }),
    { env: { ...server.env, ...sync.env } },
  );
}

for (const theme of ["light", "dark"] as const) {
  test(`a server restored from a backup is told in Settings while the work goes up again, then once in a message, in the ${theme} theme`, async () => {
    await withScripts(NORTHWIND, async (app, { server, sync }) => {
      const page = await connectedApp(app, theme);
      const card = resendCard(page);
      await expect(card).toHaveCount(0);

      sync.write(STARTED);
      await comeToTheFront(page);
      await expect(card).toContainText("Sending your work to Northwind again");
      await expect(card).toContainText("0%");
      await capture(page, "card-started");

      sync.write(HALFWAY);
      await expect(async () => {
        await comeToTheFront(page);
        await expect(card).toContainText("38%", { timeout: 1000 });
      }).toPass();
      await expect(card).toContainText(
        `25 of 65 tasks · 90 of 236 documents, with their comments.`,
      );
      await expect(card).toContainText(WHY);
      await expect(
        card.getByRole("progressbar", {
          name: "Sending your work to Northwind again",
        }),
      ).toHaveJSProperty("value", 38);
      await expectNoAccessibilityViolations(page, { electron: true });
      await capture(page, "card-halfway");

      await leaveSettings(page);
      await expect(page).toHaveURL(NEW_TASK_URL);
      await expect(syncStatus(page)).toHaveText("Uploading 38%");
      await capture(page, "foot-halfway");

      server.write({ ...NORTHWIND, answers: "unreachable" });
      await comeToTheFront(page);
      await expect(syncStatus(page)).toHaveText("Offline");
      await capture(page, "foot-offline");
      server.write(NORTHWIND);
      await comeToTheFront(page);
      await expect(syncStatus(page)).toHaveText("Uploading 38%");

      sync.write({ ...SENT, behind: true });
      await comeToTheFront(page);
      await expect(syncStatus(page)).toHaveText("Syncing");
      const said = toast(page, "Northwind was restored from a backup");
      await expect(said).toHaveCount(0);

      sync.write(restored());
      await comeToTheFront(page);
      await expect(syncStatus(page)).toHaveText("Synced");
      await expect(said).toBeVisible();
      await expect(said).toContainText(COLLEAGUES);
      await expect(toast(page, "Everything is on the server")).toHaveCount(0);
      await expectNoAccessibilityViolations(page, { electron: true });
      await capture(page, "message");

      await said.getByRole("button", { name: "Dismiss" }).focus();
      await page.keyboard.press("Enter");
      await expect(said).toHaveCount(0);
      await comeToTheFront(page);
      await openOrganization(app, page);
      await expect(card).toHaveCount(0);
      await expect(said).toHaveCount(0);
      await expect(restoredCard(page)).toContainText(COLLEAGUES);
      await expectNoAccessibilityViolations(page, { electron: true });
      await capture(page, "restored-card");
    });
  });
}

test("a long organization name wraps in the card, and a narrow window scrolls nothing sideways", async () => {
  await withScripts({ organisation: LONG_NAME }, async (app, { sync }) => {
    const page = await connectedApp(app, "light");
    sync.write(HALFWAY);
    await comeToTheFront(page);
    const card = resendCard(page);
    await expect(card).toContainText(`Sending your work to ${LONG_NAME} again`);
    await capture(page, "long-name");

    await page.setViewportSize(NARROW);
    await card.scrollIntoViewIfNeeded();
    await expect(card.getByText("38%")).toBeInViewport({ ratio: 1 });
    await expect(card.getByRole("progressbar")).toBeInViewport({ ratio: 1 });
    expect(
      await page.evaluate(
        () =>
          document.documentElement.scrollWidth -
          document.documentElement.clientWidth,
      ),
    ).toBe(0);
    expect(
      await card.evaluate((node) => node.scrollWidth - node.clientWidth),
    ).toBe(0);

    await capture(page, "narrow");

    sync.write(restored());
    await comeToTheFront(page);
    const said = toast(page, `${LONG_NAME} was restored from a backup`);
    await expect(said).toBeInViewport({ ratio: 1 });
    await capture(page, "narrow-message");
  });
});

test("a first upload never speaks of a restore", async () => {
  await withScripts(NORTHWIND, async (app, { sync }) => {
    const page = await connectedApp(app, "light");
    sync.write(uploadAt({ sent: 1, total: 2 }, { sent: 0, total: 0 }));
    await comeToTheFront(page);
    await expect(resendCard(page)).toContainText(
      "Uploading your work to Northwind",
    );
    await expect(resendCard(page)).not.toContainText("restored");
    sync.write(uploadAt({ sent: 2, total: 2 }, { sent: 0, total: 0 }));
    await comeToTheFront(page);
    await expect(toast(page, "Everything is on the server")).toBeVisible();
    await expect(toast(page, "restored from a backup")).toHaveCount(0);
  });
});
