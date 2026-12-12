import { createHash } from "node:crypto";
import { existsSync, readFileSync, rmSync } from "node:fs";
import { join, relative } from "node:path";

import { expect, type Locator, type Page, test } from "@playwright/test";

import { cleanCreatedTasks, createTask } from "./created-task.js";
import { pdfOf, pngOf, writeTaskFile } from "./drawn-files.js";
import { withApp } from "./launch-app.js";
import { openTaskWork } from "./new-task-screen.js";
import { writeTaskDocument } from "./reader-screen.js";
import {
  connectTo,
  type RealServer,
  useRealPostgres,
  withRealServer,
} from "./real-server.js";
import { openApp, openOrganization } from "./server-screen.js";
import { leaveSettings, OWNER, rowsOf, syncStatus } from "./sync-screen.js";

const TITLE = "Throttle the tokens";
const SERVER_TASK = [
  "# Throttle the tokens",
  "",
  "Edited on this device.",
  "",
].join("\n");
const PLAN = ["# The plan", "", "We throttle every token by key.", ""].join(
  "\n",
);
const REPORT = "<!doctype html><title>Report</title><p>Tokens throttled.</p>";
const DIAGRAM = pngOf(4, 3);
const SPEC = pdfOf(2);
const WRITTEN: Record<string, string | Buffer> = {
  "task.md": SERVER_TASK,
  "plan.md": PLAN,
  "report.html": REPORT,
  "diagram.png": DIAGRAM,
  "spec.pdf": SPEC,
};
const REWRITTEN_PLAN = [
  "# The plan",
  "",
  "We throttle every token by key and by member.",
  "",
].join("\n");
const KEEPS_A_CONVERSATION = { env: { FAKE_AGENT_CONVERSATION: "keep" } };
const RESTORES_FROM_THE_SERVER = 240_000;

useRealPostgres();

test.afterEach(() => {
  cleanCreatedTasks();
});

function hashOf(content: string | Buffer): string {
  return createHash("sha256").update(content).digest("hex");
}

async function serverHolds(
  server: RealServer,
  { worktree, taskFolder }: { worktree: string; taskFolder: string },
  written: Record<string, string | Buffer> = WRITTEN,
): Promise<void> {
  const wanted = Object.entries(written)
    .map(
      ([name, text]) =>
        `${relative(worktree, join(taskFolder, name))}:${hashOf(text)}`,
    )
    .toSorted();
  await expect
    .poll(
      async () =>
        rowsOf(await server.dump(), "document")
          .map((row) => `${String(row.path)}:${String(row.content_hash)}`)
          .toSorted(),
      { timeout: 60_000 },
    )
    .toEqual(wanted);
}

function missingScreen(page: Page): Locator {
  return page.getByRole("alert", { name: "Missing worktree" });
}

function restoredToast(page: Page): Locator {
  return page
    .locator("[data-sonner-toast]")
    .filter({ hasText: "Task restored" });
}

async function restoreTheMissingWorktree(
  page: Page,
  { taskId, worktree }: { taskId: string; worktree: string },
): Promise<void> {
  rmSync(worktree, { recursive: true, force: true });
  await leaveAndReopen(page, taskId);
  const missing = missingScreen(page);
  await expect(missing).toContainText("The worktree of this task is missing");
  await missing.getByRole("button", { name: "Restore" }).click();
}

async function archiveAndRestore(
  page: Page,
  { worktree }: { worktree: string },
): Promise<void> {
  await page
    .getByRole("tree", { name: "Tasks" })
    .getByRole("treeitem", { level: 1, name: TITLE, exact: true })
    .click({ button: "right" });
  await page
    .getByRole("menu")
    .getByRole("menuitem", { name: "Archive" })
    .click();
  await page
    .getByRole("dialog", { name: `Archive task “${TITLE}”?` })
    .getByRole("button", { name: /^Archive/u })
    .click();
  await expect
    .poll(() => existsSync(worktree), { timeout: 60_000 })
    .toBe(false);
  await page
    .getByRole("navigation", { name: "Main" })
    .getByRole("link", { name: "Archived" })
    .click();
  await page
    .getByRole("list", { name: "Archived" })
    .getByRole("listitem")
    .filter({ hasText: TITLE })
    .getByRole("button", { name: "Restore" })
    .click();
  await expect(restoredToast(page)).toBeVisible({ timeout: 60_000 });
  await expect(restoredToast(page)).toHaveCount(0, { timeout: 30_000 });
}

async function leaveAndReopen(page: Page, taskId: string): Promise<void> {
  await page
    .getByRole("navigation", { name: "Main" })
    .getByRole("link", { name: "Archived" })
    .click();
  await openTaskWork(page, taskId);
}

test("a worktree deleted outside Verdikt gets back from the server every document written since it was made, the server's task.md, and the server's copy of a document rewritten since the last archive", async () => {
  test.setTimeout(RESTORES_FROM_THE_SERVER);
  await withRealServer(async (server) => {
    await server.createOwner(OWNER);
    await withApp(
      test.info().outputPath("user-data"),
      async (app) => {
        const page = await openApp(app, "light");
        await openOrganization(app, page);
        await connectTo(page, server, OWNER);
        await expect(
          page.getByLabel("Organization", { exact: true }),
        ).toBeVisible();
        await leaveSettings(page);
        await expect(syncStatus(page)).toHaveText("Synced");
        const created = await createTask(app, page, TITLE);
        writeTaskDocument(created.taskFolder, "task.md", SERVER_TASK);
        writeTaskDocument(created.taskFolder, "plan.md", PLAN);
        writeTaskDocument(created.taskFolder, "report.html", REPORT);
        writeTaskFile(created.taskFolder, "diagram.png", DIAGRAM);
        writeTaskFile(created.taskFolder, "spec.pdf", SPEC);
        await serverHolds(server, created);

        await restoreTheMissingWorktree(page, created);

        const restoring = page.getByRole("status", { name: "Restoring" });
        await expect(restoring).toContainText("Restoring the worktree");
        await expect(restoring.getByRole("listitem")).toHaveCount(4);
        await expect(restoredToast(page)).toBeVisible({ timeout: 60_000 });

        for (const [name, content] of Object.entries(WRITTEN)) {
          const file = join(created.taskFolder, name);
          expect(existsSync(file)).toBe(true);
          expect(readFileSync(file).equals(Buffer.from(content))).toBe(true);
        }
        expect(
          readFileSync(join(created.taskFolder, "..", ".gitignore"), "utf8"),
        ).toBe("*\n");
        await expect(missingScreen(page)).toHaveCount(0);
        await expect(restoredToast(page)).toHaveCount(0, { timeout: 30_000 });

        await archiveAndRestore(page, created);
        writeTaskDocument(created.taskFolder, "plan.md", REWRITTEN_PLAN);
        await serverHolds(server, created, {
          ...WRITTEN,
          "plan.md": REWRITTEN_PLAN,
        });
        await restoreTheMissingWorktree(page, created);
        await expect(restoredToast(page)).toBeVisible({ timeout: 60_000 });
        expect(readFileSync(join(created.taskFolder, "plan.md"), "utf8")).toBe(
          REWRITTEN_PLAN,
        );
      },
      KEEPS_A_CONVERSATION,
    );
  });
});
