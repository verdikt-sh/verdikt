import { expect, type Locator, type Page, test } from "@playwright/test";

import { cleanCreatedTasks, createTask } from "./created-task.js";
import {
  fakeClaudeAccounts,
  TERMINAL_ACCOUNT,
} from "./fake-claude-accounts.js";
import { withApp } from "./launch-app.js";
import { connectTo, useRealPostgres, withRealServer } from "./real-server.js";
import {
  openApp,
  openOrganization,
  openSpaceMenu,
  sidebar,
} from "./server-screen.js";
import { claudeStarts, openSessionView } from "./session-screen.js";
import { leaveSettings, OWNER } from "./sync-screen.js";
import { expectTerminalText } from "./terminal-screen.js";

const CREATES_A_TASK = 120_000;
const WORK_ACCOUNT = "robin@northwind.example.com";
const IN_NORTHWIND = "Rate card for Northwind";
const IN_PERSONAL = "Notes kept on this device";

test.afterEach(() => {
  cleanCreatedTasks();
});

async function openAgents(page: Page): Promise<void> {
  await sidebar(page)
    .locator("footer")
    .getByRole("link", { name: "Settings" })
    .click();
  await page
    .getByRole("navigation", { name: "Settings" })
    .getByRole("link", { name: "Agents" })
    .click();
  await expect(
    page.getByRole("region", { name: "Claude accounts" }),
  ).toContainText(TERMINAL_ACCOUNT);
}

async function addAccount(page: Page, email: string): Promise<void> {
  await page.getByRole("button", { name: "Add account" }).click();
  await page.getByRole("button", { name: "Enter a code" }).click();
  await page.getByLabel("Code from Claude").fill(email);
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(
    page.getByRole("button", { name: `Actions for ${email}` }),
  ).toBeVisible();
}

function accountOf(page: Page, space: string): Locator {
  return page.getByRole("combobox", {
    name: new RegExp(`^Claude account of ${space}: `, "u"),
  });
}

async function pickAccount(
  page: Page,
  { space, email }: { space: string; email: string },
): Promise<void> {
  await accountOf(page, space).click();
  await page
    .getByRole("option", { name: new RegExp(`^${email}`, "u") })
    .click();
}

async function showSpace(
  page: Page,
  { from, to }: { from: string; to: string },
): Promise<void> {
  const menu = await openSpaceMenu(page, from);
  await menu.getByRole("menuitemradio", { name: to }).click();
  await expect(
    sidebar(page).locator("footer").getByRole("button", { name: to }),
  ).toBeVisible();
}

function accountShown(page: Page, email: string): Locator {
  return page
    .getByRole("banner")
    .getByRole("link", { name: `Claude account: ${email}` });
}

test.describe("against a real server", () => {
  useRealPostgres();

  test("starts the sessions of each space with its account, and lets a running one take the new account", async () => {
    test.setTimeout(4 * CREATES_A_TASK);
    const claude = fakeClaudeAccounts();
    await withRealServer(async (northwind) => {
      await northwind.createOwner(OWNER);
      await withApp(
        test.info().outputPath("user-data"),
        async (app) => {
          const page = await openApp(app, "light");
          await openOrganization(app, page);
          await connectTo(page, northwind, OWNER);
          await expect(page.getByRole("heading", { level: 1 })).toHaveText(
            "Northwind",
          );
          await leaveSettings(page);

          await openAgents(page);
          await expect(accountOf(page, "Northwind")).toHaveCount(0);
          await addAccount(page, WORK_ACCOUNT);
          await pickAccount(page, { space: "Northwind", email: WORK_ACCOUNT });
          await pickAccount(page, {
            space: "Personal",
            email: TERMINAL_ACCOUNT,
          });
          await expect(accountOf(page, "Northwind")).toContainText(
            WORK_ACCOUNT,
          );
          await page.keyboard.press("Escape");

          const shared = await createTask(app, page, IN_NORTHWIND);
          await expect.poll(claude.startedOn).toEqual([WORK_ACCOUNT]);
          await showSpace(page, { from: "Northwind", to: "Personal" });
          await createTask(app, page, IN_PERSONAL);
          await expect
            .poll(claude.startedOn)
            .toEqual([WORK_ACCOUNT, TERMINAL_ACCOUNT]);

          await openAgents(page);
          await pickAccount(page, {
            space: "Northwind",
            email: TERMINAL_ACCOUNT,
          });
          const question = page.getByRole("dialog", {
            name: `Use ${TERMINAL_ACCOUNT} in Northwind?`,
          });
          await expect(question).toContainText("1 session is running");
          await question
            .getByRole("radio", { name: "Decide in each session" })
            .click();
          await question.getByRole("button", { name: /^Change/u }).click();
          await expect(question).toHaveCount(0);
          await page.keyboard.press("Escape");

          await showSpace(page, { from: "Personal", to: "Northwind" });
          await openSessionView(page, shared, IN_NORTHWIND);
          await expect(accountShown(page, WORK_ACCOUNT)).toBeVisible();
          await expect(
            page.getByRole("button", { name: `Keep ${WORK_ACCOUNT}` }),
          ).toBeVisible();
          await page
            .getByRole("button", { name: `Switch to ${TERMINAL_ACCOUNT}` })
            .click();

          await expect
            .poll(claude.startedOn)
            .toEqual([WORK_ACCOUNT, TERMINAL_ACCOUNT, TERMINAL_ACCOUNT]);
          expect(claudeStarts().at(-1)?.args).toContain(shared.sessionId);
          await expect(accountShown(page, TERMINAL_ACCOUNT)).toBeVisible();
          await expectTerminalText(page, "fake claude");
          await expect(
            page.getByRole("button", { name: `Keep ${WORK_ACCOUNT}` }),
          ).toHaveCount(0);
        },
        { env: claude.env },
      );
    });
  });
});
