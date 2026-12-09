import { existsSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";

import { expect, type Locator, type Page, test } from "@playwright/test";
import { expectNoAccessibilityViolations } from "@repo/e2e/accessibility";

import { prepareTestHome } from "../../../scripts/test-env/isolated-env.mts";
import { cleanCreatedTasks, createTask } from "./created-task.js";
import { type TestHome, withApp } from "./launch-app.js";
import { connectTo, useRealPostgres, withRealServer } from "./real-server.js";
import {
  APP_URL,
  comeToTheFront,
  connect,
  connectedApp,
  EMAIL,
  openApp,
  openOrganization,
  reopenApp,
  sidebar,
} from "./server-screen.js";
import { sessionRow } from "./session-screen.js";
import {
  idsOf,
  leaveSettings,
  OWNER,
  rowsOf,
  serverRow,
  syncStatus,
} from "./sync-screen.js";
import { NORTHWIND, TestServer } from "./test-server.js";
import { NOTHING_TO_SEND, TestSync } from "./test-sync.js";

const CREATES_A_TASK = 120_000;

let home: TestHome | null = null;

test.afterEach(() => {
  cleanCreatedTasks();
  if (home !== null) {
    rmSync(home.home, { recursive: true, force: true });
    home = null;
  }
});

function footer(page: Page): Locator {
  return sidebar(page).locator("footer");
}

function toast(page: Page, text: string): Locator {
  return page
    .getByRole("region", { name: "Notifications" })
    .getByRole("listitem")
    .filter({ hasText: text });
}

function connectForm(page: Page): Locator {
  return page.getByRole("form", { name: "Connect with an existing account" });
}

function scripted(): { server: TestServer; sync: TestSync } {
  const server = new TestServer(test.info().outputPath("test-server"));
  const sync = new TestSync(test.info().outputPath("test-sync"));
  server.write(NORTHWIND);
  sync.write(NOTHING_TO_SEND);
  return { server, sync };
}

async function askToDisconnect(page: Page): Promise<Locator> {
  await page
    .getByRole("group", { name: "Disconnect" })
    .getByRole("button", { name: "Disconnect" })
    .click();
  const dialog = page.getByRole("dialog", {
    name: "Disconnect from Northwind?",
  });
  await expect(dialog).toBeVisible();
  return dialog;
}

async function disconnected(page: Page): Promise<void> {
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(toast(page, "Disconnected")).toContainText(
    "Your tasks are back in Personal, on this device.",
  );
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "Organization",
  );
  await expect(connectForm(page)).toBeVisible();

  await page.getByRole("link", { name: "Back to app" }).click();
  await expect(footer(page).getByText("Only copy is local")).toBeVisible();
  await expect(footer(page).getByText("Northwind")).toHaveCount(0);
}

test("Disconnect asks first, then goes back to solo on ⌘↵ and keeps the tasks on this device, even after a relaunch", async () => {
  test.setTimeout(CREATES_A_TASK);
  const { server, sync } = scripted();
  const testHome = prepareTestHome();
  home = testHome;
  const options = { env: { ...server.env, ...sync.env }, home: testHome };
  const userData = test.info().outputPath("user-data");
  const title = "Implement the middleware";
  const task = await withApp(
    userData,
    async (app) => {
      const page = await openApp(app, "light");
      const created = await createTask(app, page, title);
      const kept = readFileSync(join(created.taskFolder, "task.md"), "utf8");
      await openOrganization(app, page);
      await connect(page);
      await expect(
        page.getByLabel("Organization", { exact: true }),
      ).toBeVisible();

      const dialog = await askToDisconnect(page);
      await expect(dialog).toContainText(
        "Your tasks in Northwind come back to Personal.",
      );
      await expect(
        dialog.getByRole("button", { name: "Cancel" }),
      ).toBeFocused();
      await expectNoAccessibilityViolations(page, { electron: true });

      await page.keyboard.press("Escape");
      await expect(dialog).toHaveCount(0);
      await expect(
        page.getByLabel("Organization", { exact: true }),
      ).toBeVisible();

      await askToDisconnect(page);
      await page.keyboard.press("ControlOrMeta+Enter");

      await disconnected(page);
      await expect(sessionRow(page, title)).toBeVisible();
      expect(readFileSync(join(created.taskFolder, "task.md"), "utf8")).toBe(
        kept,
      );
      expect(existsSync(created.worktree)).toBe(true);
      return created;
    },
    options,
  );

  await withApp(
    userData,
    async (app) => {
      const page = await reopenApp(app);
      const { taskId, sessionId } = task;
      await expect(page).toHaveURL(`${APP_URL}tasks/${taskId}`);
      const view = page.getByRole("main", { name: "Task" });
      await expect(
        view.getByRole("heading", { level: 1, name: title }),
      ).toBeVisible();
      expect(existsSync(task.worktree)).toBe(true);
      await expect(view).not.toContainText("Worktree missing");
      await expect(
        view
          .getByRole("region", { name: "Sessions" })
          .getByRole("link", { name: new RegExp(title, "u") }),
      ).toHaveAttribute("href", `/tasks/${taskId}/sessions/${sessionId}`);
      await expect(footer(page).getByText("Only copy is local")).toBeVisible();
      await expect(
        sidebar(page)
          .getByRole("tree", { name: "Tasks" })
          .getByRole("treeitem", { level: 1, name: title }),
      ).toHaveAttribute("aria-selected", "true");
      await openOrganization(app, page);
      await expect(connectForm(page)).toBeVisible();
      await expect(page.getByText(EMAIL)).toHaveCount(0);
    },
    options,
  );
});

test.describe("against a real server", () => {
  useRealPostgres();

  test("Disconnect while offline drops what waited for the organization, keeps every task in Personal, and sends none of them once connected again", async () => {
    test.setTimeout(4 * CREATES_A_TASK);
    await withRealServer(async (server) => {
      await server.createOwner(OWNER);

      await withApp(test.info().outputPath("user-data"), async (app) => {
        const page = await openApp(app, "light");
        await createTask(app, page, "Written in Personal");
        await openOrganization(app, page);
        await connectTo(page, server, OWNER);
        await expect(
          page.getByLabel("Organization", { exact: true }),
        ).toBeVisible();
        await leaveSettings(page);
        const shared = await createTask(app, page, "Implement the middleware");
        await expect(syncStatus(page)).toHaveText("Synced");

        await server.stop();
        await comeToTheFront(page);
        await expect(syncStatus(page)).toHaveText("Offline");
        await createTask(app, page, "Written while offline");
        await openOrganization(app, page);
        await expect(serverRow(page)).toContainText("on this device");

        await askToDisconnect(page);
        await page.keyboard.press("ControlOrMeta+Enter");
        await disconnected(page);
        for (const title of [
          "Written in Personal",
          "Implement the middleware",
          "Written while offline",
        ]) {
          await expect(sessionRow(page, title)).toBeVisible();
        }

        await server.restart();
        expect(idsOf(rowsOf(await server.dump(), "task"))).toEqual([
          shared.taskId,
        ]);

        await openOrganization(app, page);
        await connectTo(page, server, OWNER);
        await expect(
          page.getByLabel("Organization", { exact: true }),
        ).toBeVisible();
        await leaveSettings(page);
        await expect(syncStatus(page)).toHaveText("Synced");
        expect(idsOf(rowsOf(await server.dump(), "task"))).toEqual([
          shared.taskId,
        ]);
      });
    });
  });
});

test("Disconnect goes back to solo at once while the server cannot be reached", async () => {
  const { server, sync } = scripted();
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await connectedApp(app, "dark");

      server.write({ ...NORTHWIND, answers: "unreachable" });
      sync.write({ ...NOTHING_TO_SEND, waiting: 3 });
      await comeToTheFront(page);
      await expect(
        page.getByLabel("Organization", { exact: true }),
      ).toContainText("3 changes wait on this device");

      await askToDisconnect(page);
      await page
        .getByRole("dialog")
        .getByRole("button", { name: /^Disconnect/u })
        .click();

      await disconnected(page);
      await expectNoAccessibilityViolations(page, { electron: true });
    },
    { env: { ...server.env, ...sync.env } },
  );
});
