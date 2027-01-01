import { mkdirSync } from "node:fs";
import { setTimeout as sleep } from "node:timers/promises";

import {
  type ElectronApplication,
  expect,
  type Locator,
  type Page,
  test,
} from "@playwright/test";

import { cleanCreatedTasks, openTaskShell } from "./created-task.js";
import { fakeShellEnv, installFakeClaude } from "./fake-claude.js";
import { withApp } from "./launch-app.js";
import { openNewTask, submitTask } from "./new-task-screen.js";
import {
  connectTo,
  type RealServer,
  useRealPostgres,
  withRealServer,
} from "./real-server.js";
import {
  APP_URL,
  comeToTheFront,
  openApp,
  openOrganization,
  openOrganizationFromFoot,
  organizationCard,
  reopenApp,
  sidebar,
} from "./server-screen.js";
import { sidebarTaskRow, taskRows } from "./sidebar-screen.js";

const OWNER = { email: "marie@northwind.dev", password: "owner-password-1" };

const UPDATE_VERDIKT =
  "Update Verdikt to 0.4.0 or later to sync with Northwind.";

const UPDATE_SERVER = "Northwind's server needs an update to 0.1.0 or later.";

const PAST_THE_FIRST_CHECKS_OF_A_LOST_SERVER_MS = 8_000;

const LEFT_SETTINGS = new RegExp(
  `^${APP_URL}(new-task(?:\\?flow=none(?:&repo=[0-9a-f-]{36})?)?|tasks/[^/]+)$`,
  "u",
);

useRealPostgres();

test.afterEach(() => {
  cleanCreatedTasks();
});

function compatibilityBanner(page: Page): Locator {
  return page
    .getByRole("alert")
    .filter({ hasText: /sync with|needs an update/ });
}

function serverBanner(page: Page, server: RealServer): Locator {
  return page
    .getByRole("status")
    .filter({ hasText: `Can't reach ${new URL(server.origin).host}.` });
}

function fakeShell(): Record<string, string> {
  const directory = test.info().outputPath("fake-claude");
  mkdirSync(directory, { recursive: true });
  return fakeShellEnv(
    installFakeClaude(directory, test.info().outputPath("agents.ndjson")),
    "echo",
  );
}

async function connectedToTheFront(
  app: ElectronApplication,
  server: RealServer,
): Promise<Page> {
  await server.createOwner(OWNER);
  const page = await openApp(app, "light");
  await openOrganization(app, page);
  await connectTo(page, server, OWNER);
  await expect(organizationCard(page)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page).toHaveURL(LEFT_SETTINGS);
  return page;
}

function taskOrder(page: Page): Promise<string[]> {
  return taskRows(page).evaluateAll((rows) =>
    rows.map((row) => row.querySelector("a")?.textContent ?? ""),
  );
}

async function expectLocalWorkGoesOn(
  app: ElectronApplication,
  page: Page,
): Promise<void> {
  await openTaskShell(app, page);
  await openNewTask(app, page);
  await submitTask(page, "Keep the order");
  await expect.poll(() => taskOrder(page)).toHaveLength(2);
  const [first = "", second = ""] = await taskOrder(page);

  await sidebarTaskRow(page, second).dragTo(sidebarTaskRow(page, first), {
    targetPosition: { x: 40, y: 4 },
  });

  await expect.poll(() => taskOrder(page)).toEqual([second, first]);
}

async function expectTheBannerUntilCheckAgain(
  server: RealServer,
  { userData, title }: { userData: string; title: string },
): Promise<void> {
  await withApp(userData, async (relaunched) => {
    const page = await reopenApp(relaunched);
    await expect(compatibilityBanner(page)).toContainText(title);
    await expect(sidebar(page)).toBeVisible();

    await server.stop();
    await sleep(PAST_THE_FIRST_CHECKS_OF_A_LOST_SERVER_MS);
    await server.restart();
    await compatibilityBanner(page)
      .getByRole("button", { name: "Check again" })
      .click();

    await expect(compatibilityBanner(page)).toHaveCount(0);
    await expect(serverBanner(page, server)).toHaveCount(0);
  });
}

test("a server that raises the app's floor pauses sharing behind a banner that stays, while local work goes on, until Check again finds the versions match", async () => {
  await withRealServer(async (server) => {
    const userData = test.info().outputPath("user-data");
    await withApp(
      userData,
      async (app) => {
        const page = await connectedToTheFront(app, server);

        await server.restart({
          env: {
            VERDIKT_COMPAT_MIN_APP_PROTOCOL: "2",
            VERDIKT_COMPAT_MIN_APP_VERSION: "0.4.0",
          },
        });
        await comeToTheFront(page);

        await expect(compatibilityBanner(page)).toContainText(UPDATE_VERDIKT);
        await expect(serverBanner(page, server)).toHaveCount(0);

        await expectLocalWorkGoesOn(app, page);

        await openOrganizationFromFoot(page, "Northwind");
        await expect(compatibilityBanner(page)).toContainText(UPDATE_VERDIKT);
      },
      { env: fakeShell() },
    );

    await expectTheBannerUntilCheckAgain(server, {
      userData,
      title: UPDATE_VERDIKT,
    });
  });
});

test("a server below the app's floor pauses sharing behind a banner that names the server's update, until Check again finds the versions match", async () => {
  await withRealServer(async (server) => {
    const userData = test.info().outputPath("user-data");
    await withApp(userData, async (app) => {
      const page = await connectedToTheFront(app, server);

      await server.restart({ env: { VERDIKT_COMPAT_PROTOCOL: "0" } });
      await comeToTheFront(page);

      await expect(compatibilityBanner(page)).toContainText(UPDATE_SERVER);
      await expect(serverBanner(page, server)).toHaveCount(0);
    });

    await expectTheBannerUntilCheckAgain(server, {
      userData,
      title: UPDATE_SERVER,
    });
  });
});

test("a stopped server shows its own banner, never a version problem", async () => {
  await withRealServer(async (server) => {
    await withApp(test.info().outputPath("user-data"), async (app) => {
      const page = await connectedToTheFront(app, server);

      await server.stop();
      await comeToTheFront(page);

      await expect(serverBanner(page, server)).toBeVisible();
      await expect(page.getByRole("alert")).toHaveCount(0);
    });
  });
});

test("a server waiting on its migration lock shows its own banner, never a version problem, until it lets go", async () => {
  await withRealServer(async (server) => {
    await withApp(test.info().outputPath("user-data"), async (app) => {
      const page = await connectedToTheFront(app, server);
      const release = await server.holdMigrationLock();
      try {
        await server.restart({ awaitReady: false });
        await comeToTheFront(page);

        await expect(serverBanner(page, server)).toBeVisible();
        await expect(page.getByRole("alert")).toHaveCount(0);
      } finally {
        await release();
      }

      await expect(async () => {
        await comeToTheFront(page);
        await expect(serverBanner(page, server)).toHaveCount(0, {
          timeout: 1000,
        });
      }).toPass();
      await expect(page.getByRole("alert")).toHaveCount(0);
    });
  });
});
