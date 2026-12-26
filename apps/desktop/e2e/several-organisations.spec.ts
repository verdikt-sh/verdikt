import {
  type ElectronApplication,
  expect,
  type Locator,
  type Page,
  test,
} from "@playwright/test";

import { cleanCreatedTasks, createTask } from "./created-task.js";
import { sendKeys, shortcut } from "./key-events.js";
import { withApp } from "./launch-app.js";
import {
  connectTo,
  joinAnotherOrganization,
  type RealServer,
  useRealPostgres,
  withRealServer,
} from "./real-server.js";
import {
  APP_URL,
  commandMenu,
  confirmMove,
  moveQuestion,
  openApp,
  openOrganization,
  openOrganizationFromFoot,
  openSpaceMenu,
  reopenApp,
  sidebar,
} from "./server-screen.js";
import { taskRow } from "./session-status-screen.js";
import { idsOf, leaveSettings, OWNER, rowsOf } from "./sync-screen.js";

const CREATES_A_TASK = 120_000;
const SECTION_GAP_PX = 32;

const IN_NORTHWIND = "Rate card for Northwind";
const IN_CONTOSO = "Onboarding for Contoso";
const IN_PERSONAL = "Notes kept on this device";
const AFTER_LEAVING = "Still shared with Northwind";

test.afterEach(() => {
  cleanCreatedTasks();
});

function shownSpace(page: Page, name: string): Locator {
  return sidebar(page).locator("footer").getByRole("button", { name });
}

function toast(page: Page, text: string): Locator {
  return page
    .getByRole("region", { name: "Notifications" })
    .getByRole("listitem")
    .filter({ hasText: text });
}

async function switchFromFoot(
  page: Page,
  { from, to }: { from: string; to: string },
): Promise<void> {
  const menu = await openSpaceMenu(page, from);
  await menu.getByRole("menuitemradio", { name: to }).click();
  await expect(shownSpace(page, to)).toBeVisible();
}

async function switchFromCommandMenu(
  app: ElectronApplication,
  page: Page,
  to: string,
): Promise<void> {
  await expect(async () => {
    await sendKeys(app, shortcut("command-menu"));
    await expect(commandMenu(page)).toBeVisible({ timeout: 1000 });
  }).toPass();
  await page.keyboard.type(`Switch to ${to}`);
  await commandMenu(page)
    .getByRole("group", { name: "Switch" })
    .getByRole("option", { name: `Switch to ${to}` })
    .click();
  await expect(commandMenu(page)).toHaveCount(0);
  await expect(shownSpace(page, to)).toBeVisible();
}

async function askToMove(page: Page, to: string): Promise<Locator> {
  await page.getByRole("button", { name: "More actions" }).click();
  await page.getByRole("menuitem", { name: "Move to organization" }).hover();
  await page.getByRole("menuitem", { name: to }).click();
  const question = moveQuestion(page, to);
  await expect(question).toBeVisible();
  return question;
}

async function tasksOn(server: RealServer): Promise<string[]> {
  return idsOf(rowsOf(await server.dump(), "task")).toSorted();
}

async function disconnectFrom(page: Page, organisation: string): Promise<void> {
  await openOrganizationFromFoot(page, organisation);
  await page
    .getByRole("group", { name: "Disconnect" })
    .getByRole("button", { name: "Disconnect" })
    .click();
  const dialog = page.getByRole("dialog", {
    name: `Disconnect from ${organisation}?`,
  });
  await expect(dialog).toContainText(
    `Your tasks in ${organisation} come back to Personal. Tasks and documents of other members are removed from this device.`,
  );
  await page.keyboard.press("ControlOrMeta+Enter");
  await expect(dialog).toHaveCount(0);
}

async function expectSpaces(
  page: Page,
  { shown, listed }: { shown: string; listed: readonly string[] },
): Promise<void> {
  const menu = await openSpaceMenu(page, shown);
  await expect(menu.getByRole("menuitemradio")).toContainText([
    "Personal",
    ...listed,
  ]);
  await page.keyboard.press("Escape");
  await expect(menu).toHaveCount(0);
}

async function gapBetween(above: Locator, below: Locator): Promise<number> {
  const [upper, lower] = await Promise.all([
    above.boundingBox(),
    below.boundingBox(),
  ]);
  if (upper === null || lower === null) {
    throw new Error("A section is not on screen");
  }
  return Math.round(lower.y - upper.y - upper.height);
}

test.describe("against two real servers", () => {
  useRealPostgres();

  test("switches between Personal and two organizations, keeps each task in its space, and moves a Personal task into one", async () => {
    test.setTimeout(6 * CREATES_A_TASK);
    await withRealServer(async (northwind) => {
      await northwind.createOwner(OWNER);
      await withRealServer(
        async (contoso) => {
          await contoso.createOwner(OWNER);

          const userData = test.info().outputPath("user-data");
          await withApp(userData, async (app) => {
            const page = await openApp(app, "light");
            await openOrganization(app, page);
            await connectTo(page, northwind, OWNER);
            await expect(
              page.getByRole("group", { name: "Organization" }),
            ).toContainText("Northwind");
            await leaveSettings(page);
            await expect(shownSpace(page, "Northwind")).toBeVisible();

            await joinAnotherOrganization(page, contoso, {
              account: OWNER,
              shown: "Northwind",
            });
            await expect(page).not.toHaveURL(
              `${APP_URL}settings/organization/connect`,
            );
            await expect(shownSpace(page, "Contoso")).toBeVisible();

            await switchFromFoot(page, { from: "Contoso", to: "Northwind" });
            const northwindTask = await createTask(app, page, IN_NORTHWIND);
            await expect(taskRow(page, IN_NORTHWIND)).toBeVisible();

            await switchFromCommandMenu(app, page, "Contoso");
            await expect(taskRow(page, IN_NORTHWIND)).toHaveCount(0);
            const contosoTask = await createTask(app, page, IN_CONTOSO);
            await expect(taskRow(page, IN_CONTOSO)).toBeVisible();

            await switchFromFoot(page, { from: "Contoso", to: "Personal" });
            await expect(taskRow(page, IN_CONTOSO)).toHaveCount(0);
            await expect(taskRow(page, IN_NORTHWIND)).toHaveCount(0);
            const personalTask = await createTask(app, page, IN_PERSONAL);

            await switchFromCommandMenu(app, page, "Northwind");
            await expect(taskRow(page, IN_NORTHWIND)).toBeVisible();
            await expect(taskRow(page, IN_CONTOSO)).toHaveCount(0);
            await expect(taskRow(page, IN_PERSONAL)).toHaveCount(0);
            await expect
              .poll(() => tasksOn(northwind))
              .toEqual([northwindTask.taskId]);
            await expect
              .poll(() => tasksOn(contoso))
              .toEqual([contosoTask.taskId]);

            await switchFromFoot(page, { from: "Northwind", to: "Personal" });
            await taskRow(page, IN_PERSONAL).click();
            await expect(page).toHaveURL(
              new RegExp(`tasks/${personalTask.taskId}`, "u"),
            );
            const keepsNone = await askToMove(page, "Contoso");
            await expect(keepsNone).toContainText("to the Contoso space");
            await expect(keepsNone).not.toContainText("conversations");
            await page.keyboard.press("Escape");
            await expect(keepsNone).toHaveCount(0);
            await expect(
              page.getByRole("button", { name: "More actions" }),
            ).toBeFocused();
            await expect(taskRow(page, IN_PERSONAL)).toBeVisible();

            await expect(await askToMove(page, "Northwind")).toContainText(
              "Its conversations are copied to the server, and no other member sees them.",
            );
            await confirmMove(page, "Northwind");

            const moved = toast(page, "Moved to Northwind");
            await expect(moved).toBeVisible();
            await expect(taskRow(page, IN_PERSONAL)).toHaveCount(0);
            await moved.getByRole("button", { name: "Open" }).click();

            await expect(shownSpace(page, "Northwind")).toBeVisible();
            await expect(page).toHaveURL(
              `${APP_URL}tasks/${personalTask.taskId}`,
            );
            await expect(taskRow(page, IN_PERSONAL)).toBeVisible();
            await expect
              .poll(() => tasksOn(northwind))
              .toEqual([northwindTask.taskId, personalTask.taskId].toSorted());
            await expect
              .poll(() => tasksOn(contoso))
              .toEqual([contosoTask.taskId]);

            await switchFromFoot(page, { from: "Northwind", to: "Contoso" });
            await disconnectFrom(page, "Contoso");
            await leaveSettings(page);
            await expect(shownSpace(page, "Personal")).toBeVisible();
            await expect(taskRow(page, IN_CONTOSO)).toBeVisible();
            await expectSpaces(page, {
              shown: "Personal",
              listed: ["Northwind"],
            });

            await switchFromFoot(page, { from: "Personal", to: "Northwind" });
            await expect(taskRow(page, IN_CONTOSO)).toHaveCount(0);
            const afterLeaving = await createTask(app, page, AFTER_LEAVING);
            await expect
              .poll(() => tasksOn(northwind))
              .toEqual(
                [
                  northwindTask.taskId,
                  personalTask.taskId,
                  afterLeaving.taskId,
                ].toSorted(),
              );
          });

          await withApp(userData, async (app) => {
            const page = await reopenApp(app);
            await expect(shownSpace(page, "Northwind")).toBeVisible();
            await expectSpaces(page, {
              shown: "Northwind",
              listed: ["Northwind"],
            });
            await switchFromFoot(page, { from: "Northwind", to: "Personal" });
            await expect(taskRow(page, IN_CONTOSO)).toBeVisible();
            await expect(taskRow(page, AFTER_LEAVING)).toHaveCount(0);

            await openOrganization(app, page);
            const gap = await gapBetween(
              page.getByRole("region", { name: "Your organizations" }),
              page.getByRole("region", {
                name: "Connect with an existing account",
              }),
            );
            expect(gap).toBe(SECTION_GAP_PX);
          });
        },
        {
          env: {
            VERDIKT_ORGANIZATION_NAME: "Contoso",
            VERDIKT_CONVERSATIONS_MAX_GB: "0",
          },
        },
      );
    });
  });
});
