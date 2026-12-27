import {
  type ElectronApplication,
  expect,
  type Locator,
  type Page,
  test,
} from "@playwright/test";

import { withApp } from "./launch-app.js";
import {
  addGitRepository,
  openNewTask,
  pickFolderWith,
  scanBothThemes,
} from "./new-task-screen.js";
import {
  connectTo,
  ORGANIZATION,
  type ServerRow,
  useRealPostgres,
  withRealServer,
} from "./real-server.js";
import type { ScriptRepo } from "./script-tasks.js";
import {
  clonedRepo,
  copiedAutomation,
  type OtherComputer,
  otherComputerOf,
} from "./seed-server-automations.js";
import { openApp, openOrganization } from "./server-screen.js";
import { resize } from "./shots.js";
import { leaveSettings, OWNER, rowsOf, syncStatus } from "./sync-screen.js";

type Walk = {
  app: ElectronApplication;
  other: OtherComputer;
  copies: () => Promise<ServerRow[]>;
};

const PULLS_IN_A_WHILE = 120_000;

const REPORT = `description: Write the report of a client
steps:
  - ask: Is the report right?
    id: approve
`;

const SYNC = `version: 2
description: Sync the contacts
inputs:
  token:
    type: text
    label: Token
    secret: true
steps:
  - ask: Are the contacts right?
    id: approve
`;

const scratch: ScriptRepo[] = [];

useRealPostgres();

test.afterEach(() => {
  for (const made of scratch.splice(0)) made.remove();
});

function repoWith(name: string, flows: Record<string, string>): ScriptRepo {
  const made = clonedRepo(name, flows);
  scratch.push(made);
  return made;
}

function row(page: Page, name: string): Locator {
  return page
    .getByRole("list", { name: "Automations" })
    .getByRole("listitem")
    .filter({ has: page.getByText(name, { exact: true }) });
}

async function openAutomations(page: Page): Promise<void> {
  await page
    .getByRole("navigation", { name: "Main" })
    .getByRole("link", { name: /^Automations/u })
    .click();
}

async function comesBack(
  seed: (other: OtherComputer) => Promise<void>,
  walk: (page: Page, more: Walk) => Promise<void>,
): Promise<void> {
  await withRealServer(async (server) => {
    await server.createOwner(OWNER);
    const other = await otherComputerOf(server);
    await seed(other);
    const repo = repoWith("reports", { "client-report": REPORT, sync: SYNC });
    await withApp(test.info().outputPath("user-data"), async (app) => {
      const page = await openApp(app, "light");
      await openNewTask(app, page);
      await addGitRepository(app, page, repo.root);
      await openOrganization(app, page);
      await connectTo(page, server, OWNER);
      await leaveSettings(page);
      await expect(syncStatus(page)).toHaveText("Synced");
      await openAutomations(page);
      await walk(page, {
        app,
        other,
        copies: async () => rowsOf(await server.dump(), "automation_copy"),
      });
    });
  });
}

test("an automation of another computer comes back off, is turned on here, and is taken over again while its page is open", async () => {
  test.setTimeout(PULLS_IN_A_WHILE);
  const report = copiedAutomation({
    name: "Client report",
    flow: "client-report",
    repo: "reports",
    cron: "0 8 * * 1-5",
  });
  await comesBack(
    (other) => other.save(report),
    async (page, { app, other, copies }) => {
      await expect(
        page.getByText(`Your automations are back from ${ORGANIZATION}, off.`),
      ).toBeVisible();
      await expect(row(page, "Client report")).toContainText(/None on this/u);
      await scanBothThemes(page);

      await page.getByRole("link", { name: "Client report" }).click();
      await expect(page.getByText(/^No run on this .+ yet\./u)).toContainText(
        "Earlier runs stay on your other computer.",
      );
      await scanBothThemes(page);
      const toggle = page.getByRole("switch", { name: "Client report" });
      await expect(toggle).not.toBeChecked();
      await toggle.press("Space");
      await expect(toggle).toBeChecked();
      await expect(page.getByText(/^Next run /u)).toBeVisible();
      await expect.poll(copies).toMatchObject([{ take_overs: 1 }]);

      await other.save({ ...report, takeOvers: 2 });
      await expect(
        page.getByText(
          "This automation runs on your other computer. Turning it on here turns it off there.",
        ),
      ).toBeVisible();
      await expect(toggle).not.toBeChecked();
      await scanBothThemes(page);

      await resize(app, 360);
      await page.setViewportSize({ width: 360, height: 820 });
      const overflow = await page
        .getByRole("main", { name: "Automation" })
        .evaluate((main) => main.scrollWidth - main.clientWidth);
      expect(overflow).toBe(0);
    },
  );
});

test("an automation that came back says the repository or the secret it needs before it is turned on", async () => {
  test.setTimeout(PULLS_IN_A_WHILE);
  await comesBack(
    async (other) => {
      await other.save(
        copiedAutomation({
          name: "Check the links",
          flow: "check-links",
          repo: "website",
          cron: "0 6 * * 1",
        }),
      );
      await other.save(
        copiedAutomation(
          {
            name: "Sync contacts",
            flow: "sync",
            repo: "reports",
            cron: "0 7 * * *",
          },
          ["token"],
        ),
      );
    },
    async (page, { app }) => {
      const links = row(page, "Check the links");
      await expect(links).toContainText("Needs website");
      await expect(links.getByRole("switch")).toHaveCount(0);
      await expect(row(page, "Sync contacts")).toContainText("Needs a secret");
      await scanBothThemes(page);

      await page.getByRole("link", { name: "Check the links" }).click();
      const website = repoWith("website", { "check-links": REPORT });
      await pickFolderWith(app, website.root);
      const add = page.getByRole("button", { name: "Add repository" });
      await expect(add).toBeVisible();
      await expect(page.getByRole("switch")).toHaveCount(0);
      await scanBothThemes(page);
      await add.click();
      const toggle = page.getByRole("switch", { name: "Check the links" });
      await toggle.click();
      await expect(toggle).toBeChecked();
      await expect(add).toHaveCount(0);

      await openAutomations(page);
      await row(page, "Sync contacts").getByRole("switch").click();
      const token = page.getByLabel(/^Token/u);
      await expect(token).toBeFocused();
      await scanBothThemes(page);
      await token.fill("typed-again");
      await page.getByRole("button", { name: "Save and turn on" }).click();
      await expect(
        page.getByRole("switch", { name: "Sync contacts" }),
      ).toBeChecked();
      await expect(page.getByText(/^Next run /u)).toBeVisible();
    },
  );
});
