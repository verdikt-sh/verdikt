import { expect, type Locator, type Page, test } from "@playwright/test";
import { expectNoAccessibilityViolations } from "@repo/e2e/accessibility";

import { withApp } from "./launch-app.js";
import { NEW_TASK_URL } from "./new-task-screen.js";
import {
  comeToTheFront,
  connectedApp,
  openApp,
  openOrganization,
  organizationCard,
  sidebar,
  tokenColor,
} from "./server-screen.js";
import { NORTHWIND, TestServer } from "./test-server.js";
import { NOTHING_TO_SEND, TestSync, uploadAt } from "./test-sync.js";

const MINUTE_MS = 60_000;
const UPLOADING = uploadAt({ sent: 25, total: 65 }, { sent: 90, total: 236 });
const UPLOADED = uploadAt({ sent: 65, total: 65 }, { sent: 236, total: 236 });

function footer(page: Page): Locator {
  return sidebar(page).locator("footer");
}

function footerStatus(page: Page): Locator {
  return footer(page).getByTitle(/ · verdikt\.northwind\.dev$/u);
}

function uploadCard(page: Page): Locator {
  return page.getByRole("status", { name: "Uploading" });
}

function serverRow(page: Page): Locator {
  return organizationCard(page)
    .locator("> div")
    .filter({ has: page.getByText("Server", { exact: true }) });
}

function toast(page: Page, text: string): Locator {
  return page
    .getByRole("region", { name: "Notifications" })
    .getByRole("listitem")
    .filter({ hasText: text });
}

async function leaveSettings(page: Page): Promise<void> {
  await page.keyboard.press("Escape");
  await expect(page).toHaveURL(NEW_TASK_URL);
}

function scripted(): { server: TestServer; sync: TestSync } {
  const server = new TestServer(test.info().outputPath("test-server"));
  const sync = new TestSync(test.info().outputPath("test-sync"));
  server.write(NORTHWIND);
  return { server, sync };
}

for (const theme of ["light", "dark"] as const) {
  test(`the first upload shows in Settings and the sidebar's foot, then says Synced once, in the ${theme} theme`, async () => {
    const { server, sync } = scripted();
    sync.write(UPLOADING);
    await withApp(
      test.info().outputPath("user-data"),
      async (app) => {
        const page = await connectedApp(app, theme);

        const card = uploadCard(page);
        await expect(card).toBeVisible();
        await expect(card).toContainText("Uploading your work to Northwind");
        await expect(card).toContainText("38%");
        await expect(card).toContainText(
          "25 of 65 tasks · 90 of 236 documents, with their comments. Keep working: everything is written to this device first.",
        );
        await expect(card.getByRole("progressbar")).toHaveJSProperty(
          "value",
          38,
        );
        await expect(card.getByRole("progressbar")).toHaveCSS("height", "6px");
        await expect(
          card.getByText("Uploading your work to Northwind"),
        ).toHaveCSS("font-size", "13px");
        await expect(serverRow(page)).toContainText("Uploading");
        await expectNoAccessibilityViolations(page, { electron: true });

        await leaveSettings(page);
        await expect(footerStatus(page)).toHaveText("Uploading 38%");
        await expect(footerStatus(page)).toHaveCSS("font-size", "11px");
        await expectNoAccessibilityViolations(page, { electron: true });

        sync.write(UPLOADED);
        await comeToTheFront(page);

        await expect(footerStatus(page)).toHaveText("Synced");
        const done = toast(page, "Everything is on the server");
        await expect(done).toBeVisible();
        await expect(done).toContainText(
          "65 tasks and 236 documents shared with Northwind",
        );

        await openOrganization(app, page);
        await expect(card).toHaveCount(0);
        const connected = serverRow(page).getByText("Connected");
        await expect(connected).toBeVisible();
        await expect(connected).toHaveCSS(
          "color",
          await tokenColor(page, "var(--success)"),
        );

        await leaveSettings(page);
        await comeToTheFront(page);
        await expect(footerStatus(page)).toHaveText("Synced");
        await expect(toast(page, "Everything is on the server")).toHaveCount(1);
      },
      { env: { ...server.env, ...sync.env } },
    );
  });
}

test("the sidebar's foot says Syncing while a change waits or the pull catches up, in the same place as Synced", async () => {
  const { server, sync } = scripted();
  sync.write({ ...NOTHING_TO_SEND, behind: true });
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await connectedApp(app, "light");
      await leaveSettings(page);
      await expect(footerStatus(page)).toHaveText("Syncing");
      const syncing = await footerStatus(page).boundingBox();

      sync.write(NOTHING_TO_SEND);
      await comeToTheFront(page);
      await expect(footerStatus(page)).toHaveText("Synced");
      expect(await footerStatus(page).boundingBox()).toEqual(syncing);

      sync.write({ ...NOTHING_TO_SEND, waiting: 2 });
      await comeToTheFront(page);
      await expect(footerStatus(page)).toHaveText("Syncing");

      sync.write(NOTHING_TO_SEND);
      await comeToTheFront(page);
      await expect(footerStatus(page)).toHaveText("Synced");
    },
    { env: { ...server.env, ...sync.env } },
  );
});

test("the sidebar's foot says Offline once the server stops answering, then Sync paused when the versions differ, and the Server row says what waits", async () => {
  const { server, sync } = scripted();
  sync.write(NOTHING_TO_SEND);
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await connectedApp(app, "light");
      await leaveSettings(page);
      await expect(footerStatus(page)).toHaveText("Synced");

      sync.write({
        ...NOTHING_TO_SEND,
        waiting: 3,
        lastSyncedAt: new Date(Date.now() - 4 * MINUTE_MS).toISOString(),
      });
      server.write({ ...NORTHWIND, answers: "unreachable" });
      await comeToTheFront(page);

      await expect(footerStatus(page)).toHaveText("Offline");
      await openOrganization(app, page);
      await expect(serverRow(page)).toContainText(
        "Last synced 4m ago · 3 changes wait on this device and go up when it answers",
      );

      sync.write({ ...NOTHING_TO_SEND, waiting: 3 });
      server.write({
        ...NORTHWIND,
        release: "0.4.0",
        appFloor: { protocol: 2, release: "0.4.0" },
      });
      await comeToTheFront(page);

      await expect(serverRow(page)).toContainText(
        "The versions differ: see the banner above. 3 changes wait on this device and go up once they match",
      );
      await leaveSettings(page);
      await expect(footerStatus(page)).toHaveText("Sync paused");
    },
    { env: { ...server.env, ...sync.env } },
  );
});

for (const theme of ["light", "dark"] as const) {
  test(`with no server, the sidebar's foot says the work is local only and leads to the settings, in the ${theme} theme`, async () => {
    await withApp(test.info().outputPath("user-data"), async (app) => {
      const page = await openApp(app, theme);

      const said = footer(page).getByText("Local only");
      await expect(said).toBeVisible();
      await expect(said).toHaveCSS("font-size", "11px");
      await expect(footer(page)).toHaveCSS("height", "44px");

      await expectNoAccessibilityViolations(page, { electron: true });

      await footer(page).getByRole("link", { name: "Settings" }).click();
      await expect(page.getByRole("heading", { level: 1 })).toHaveText(
        "General",
      );
    });
  });
}

const LONG_NAME = "Contoso Research and Development";

const READABLE_NAME_PX = 45;

async function sidebarAt(page: Page, width: number): Promise<void> {
  const now = await sidebar(page).boundingBox();
  const handle = await page
    .getByRole("separator", { name: "Resize sidebar" })
    .boundingBox();
  if (now === null || handle === null) {
    throw new Error("the sidebar is not shown");
  }
  const x = handle.x + handle.width / 2;
  const y = handle.y + handle.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + width - now.width, y, { steps: 8 });
  await page.mouse.up();
  await expect
    .poll(async () =>
      Math.round((await sidebar(page).boundingBox())?.width ?? 0),
    )
    .toBe(width);
}

async function expectTheFootHolds(page: Page): Promise<void> {
  const name = await footer(page).getByText(LONG_NAME).boundingBox();
  const status = await footerStatus(page).boundingBox();
  const report = await footer(page)
    .getByRole("button", { name: "Report a problem" })
    .boundingBox();
  if (name === null || status === null || report === null) {
    throw new Error("the sidebar's foot is not whole");
  }
  expect(name.width).toBeGreaterThanOrEqual(READABLE_NAME_PX);
  expect(name.x + name.width).toBeLessThanOrEqual(status.x);
  expect(status.x + status.width).toBeLessThanOrEqual(report.x);
  await expect
    .poll(() =>
      footer(page).evaluate((foot) => foot.scrollWidth - foot.clientWidth),
    )
    .toBe(0);
}

test("the sidebar's foot keeps the organisation's name readable beside each sync status, at the default and the least width", async () => {
  const { server, sync } = scripted();
  const northwind = { ...NORTHWIND, organisation: LONG_NAME };
  server.write(northwind);
  sync.write(UPLOADING);
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await connectedApp(app, "light");
      await leaveSettings(page);

      for (const [status, change] of [
        ["Uploading 38%", () => undefined],
        [
          "Offline",
          () => {
            sync.write(NOTHING_TO_SEND);
            server.write({ ...northwind, answers: "unreachable" });
          },
        ],
        [
          "Sync paused",
          () => {
            server.write({
              ...northwind,
              release: "0.4.0",
              appFloor: { protocol: 2, release: "0.4.0" },
            });
          },
        ],
      ] as const) {
        change();
        await comeToTheFront(page);
        await expect(footerStatus(page)).toHaveText(status);
        await expect(footerStatus(page)).toHaveAttribute(
          "title",
          `${status} · verdikt.northwind.dev`,
        );
        for (const width of [200, 260]) {
          await sidebarAt(page, width);
          await expectTheFootHolds(page);
        }
      }
    },
    { env: { ...server.env, ...sync.env } },
  );
});

test("solo, the sidebar's foot keeps Personal whole at the default and the least width", async () => {
  await withApp(test.info().outputPath("user-data"), async (app) => {
    const page = await openApp(app, "light");
    const name = footer(page).getByText("Personal", { exact: true });
    for (const width of [200, 260]) {
      await sidebarAt(page, width);
      expect(
        await name.evaluate((text) => text.scrollWidth - text.clientWidth),
      ).toBe(0);
    }
  });
});
