import { existsSync } from "node:fs";

import { expect, type Page, test } from "@playwright/test";
import { hardKill } from "@repo/host/test/process-probe";

import { cleanCreatedTasks, createTask } from "./created-task.js";
import { fakeClaude } from "./fake-claude.js";
import { installSlowGit, type SlowGit } from "./git-repo.js";
import { hostCalls, watchHostCalls } from "./host-calls.js";
import { TIMING_TAG, withApp } from "./launch-app.js";
import { taskRows } from "./sidebar-screen.js";

const TITLE = "Fix the login";
const OTHER = "Write the docs";
const SLOW_GIT_SECONDS = 6;
const RESTORES_A_TASK = 120_000;
const AT_ONCE = { timeout: 1000 };
const WHILE_GIT_SLEEPS = { timeout: (SLOW_GIT_SECONDS - 2) * 1000 };
const WAITS_FOR_THE_END = /^task\.restoreSettled$|\.watch/u;

let shim: SlowGit | null = null;

test.afterEach(() => {
  if (shim !== null) {
    hardKill(shim.pids());
    shim = null;
  }
  cleanCreatedTasks();
});

async function waitingCallsSince(page: Page, since: number) {
  return (await hostCalls(page))
    .filter(
      (call) =>
        call.sentAt >= since &&
        call.answeredAt === null &&
        !WAITS_FOR_THE_END.test(call.procedure),
    )
    .map((call) => call.procedure);
}

async function archiveFromRow(page: Page, title: string): Promise<void> {
  await taskRows(page).filter({ hasText: title }).click({ button: "right" });
  await page
    .getByRole("menu")
    .getByRole("menuitem", { name: "Archive" })
    .click();
  const dialog = page.getByRole("dialog", { name: `Archive task “${title}”?` });
  await dialog.getByRole("button", { name: /^Archive/u }).click();
  await expect(dialog).toHaveCount(0);
}

test(
  "a restored task comes first in the sidebar and shows its worktree step under way while git still recreates the worktree",
  { tag: TIMING_TAG },
  async () => {
    test.setTimeout(RESTORES_A_TASK);
    const slowGit = installSlowGit(
      test.info().outputPath(),
      SLOW_GIT_SECONDS,
      "worktree",
      { armed: false },
    );
    shim = slowGit;
    const env = fakeClaude();
    await withApp(
      test.info().outputPath("user-data"),
      async (app) => {
        const page = await watchHostCalls(app);
        const restored = await createTask(app, page, TITLE);
        await createTask(app, page, OTHER, { repo: restored.repo });
        await archiveFromRow(page, TITLE);
        await expect.poll(() => existsSync(restored.worktree)).toBe(false);
        slowGit.arm();
        await page
          .getByRole("navigation", { name: "Main" })
          .getByRole("link", { name: "Archived" })
          .click();
        const row = page
          .getByRole("list", { name: "Archived" })
          .getByRole("listitem")
          .filter({ hasText: TITLE });
        const clickedAt = await page.evaluate(() => performance.now());

        await row.getByRole("button", { name: "Restore" }).click();

        await expect(taskRows(page).first()).toHaveAccessibleName(
          `${TITLE}, off`,
          AT_ONCE,
        );
        const steps = page
          .getByRole("status", { name: "Restoring" })
          .getByRole("listitem");
        await expect(steps.first()).toHaveAttribute(
          "data-state",
          "now",
          AT_ONCE,
        );
        await expect.poll(() => slowGit.started()).toBe(true);
        await expect
          .poll(() => waitingCallsSince(page, clickedAt), WHILE_GIT_SLEEPS)
          .toEqual([]);
        expect(slowGit.finished()).toBe(false);
        expect(existsSync(restored.worktree)).toBe(false);
        const restores = (await hostCalls(page)).filter(
          (call) => call.procedure === "task.restore",
        );
        expect(restores).toHaveLength(1);
        expect(restores[0]?.answeredAt).not.toBeNull();
      },
      { env: { ...env, PATH: `${slowGit.bin}:${env.PATH ?? ""}` } },
    );
  },
);
