import {
  type ElectronApplication,
  expect,
  type Locator,
  type Page,
  test,
} from "@playwright/test";

import {
  checkServer,
  installHostClientProbe,
  probedHostPid,
} from "./host-client-probe.js";
import { TIMING_TAG, withApp } from "./launch-app.js";
import {
  longTasksSeen,
  recordLongTasks,
  watchLongTasks,
} from "./long-tasks.js";
import { NEW_TASK_URL } from "./new-task-screen.js";
import {
  startRecordingRenders,
  stopRecordingRenders,
  windowRecordingRenders,
} from "./render-budget.js";
import { rest, windowCountingCallbacks } from "./rest-budget.js";
import {
  connect,
  openApp,
  openOrganization,
  sidebar,
} from "./server-screen.js";
import { NORTHWIND, TestServer } from "./test-server.js";
import { TestSync, uploadAt } from "./test-sync.js";

const TASKS = 1000;
const STEPS = 40;
const STEP = TASKS / STEPS;
const NO_DOCUMENTS = { sent: 0, total: 0 };

function footerStatus(page: Page): Locator {
  return sidebar(page)
    .locator("footer")
    .getByTitle("Connected to verdikt.northwind.dev");
}

function uploadCard(page: Page): Locator {
  return page.getByRole("status", { name: "Uploading" });
}

function uploadedToast(page: Page): Locator {
  return page
    .getByRole("region", { name: "Notifications" })
    .getByRole("listitem")
    .filter({ hasText: "Everything is on the server" });
}

async function uploadedNoticeGone(page: Page): Promise<void> {
  await expect(uploadedToast(page)).toBeVisible();
  await expect(uploadedToast(page)).toHaveCount(0);
}

function sentAt(step: number): number {
  return Math.min(step * STEP, TASKS);
}

function writeStep(sync: TestSync, step: number): void {
  sync.write(uploadAt({ sent: sentAt(step), total: TASKS }, NO_DOCUMENTS));
}

function percentAt(step: number): string {
  return `${String(Math.floor((sentAt(step) / TASKS) * 100))}%`;
}

async function stepShown(
  page: Page,
  { sync, step, shown }: { sync: TestSync; step: number; shown: Locator },
): Promise<void> {
  writeStep(sync, step);
  await expect
    .poll(async () => {
      await checkServer(page);
      return shown.textContent();
    })
    .toContain(percentAt(step));
}

async function leaveSettings(page: Page): Promise<void> {
  await page.keyboard.press("Escape");
  await expect(page).toHaveURL(NEW_TASK_URL);
}

async function probedOnceHomeThenConnected(
  app: ElectronApplication,
  page: Page,
): Promise<void> {
  await openApp(app, "light");
  await installHostClientProbe(page, test.info().outputPath("probe"));
  await probedHostPid(page);
  await openOrganization(app, page);
  await connect(page);
  await expect(page.getByLabel("Organization", { exact: true })).toBeVisible();
}

function scripted(): { server: TestServer; sync: TestSync } {
  const server = new TestServer(test.info().outputPath("test-server"));
  const sync = new TestSync(test.info().outputPath("test-sync"));
  server.write(NORTHWIND);
  writeStep(sync, 0);
  return { server, sync };
}

test(
  "an upload of 1000 tasks in 40 steps renders only the upload card and the sidebar's foot, its long tasks recorded",
  { tag: TIMING_TAG },
  async () => {
    const { server, sync } = scripted();
    await withApp(
      test.info().outputPath("user-data"),
      async (app) => {
        const page = await windowRecordingRenders(app);
        await probedOnceHomeThenConnected(app, page);
        const card = uploadCard(page);
        await expect(card).toContainText("0%");
        await watchLongTasks(page);

        await startRecordingRenders(page);
        for (let step = 1; step <= STEPS / 2; step += 1) {
          await stepShown(page, { sync, step, shown: card });
        }
        const inCard = await stopRecordingRenders(page, [card]);

        await leaveSettings(page);
        const foot = footerStatus(page);
        await expect(foot).toContainText(percentAt(STEPS / 2));
        await startRecordingRenders(page);
        for (let step = STEPS / 2 + 1; step < STEPS; step += 1) {
          await stepShown(page, { sync, step, shown: foot });
        }
        const inFoot = await stopRecordingRenders(page, [
          sidebar(page).locator("footer"),
        ]);

        for (const renders of [inCard, inFoot]) {
          expect(renders.count).toBeGreaterThan(0);
          expect(renders.outside).toEqual([]);
        }
        recordLongTasks(
          "Upload of 1,000 tasks in 40 steps",
          await longTasksSeen(page),
        );
      },
      { env: { ...server.env, ...sync.env } },
    );
  },
);

test(
  "once Synced, the upload leaves nothing running at rest",
  { tag: TIMING_TAG },
  async () => {
    const { server, sync } = scripted();
    await withApp(
      test.info().outputPath("user-data"),
      async (app) => {
        const page = await windowCountingCallbacks(app);
        await probedOnceHomeThenConnected(app, page);
        await expect(uploadCard(page)).toBeVisible();

        writeStep(sync, STEPS);
        await checkServer(page);
        await expect(uploadCard(page)).toHaveCount(0);
        await leaveSettings(page);
        await expect(footerStatus(page)).toHaveText("Synced");
        await page.mouse.move(0, 0);
        await uploadedNoticeGone(page);

        expect(await rest(page)).toEqual({
          callbacks: 0,
          animations: 0,
          glyphAnimations: 0,
        });
        await openOrganization(app, page);
        expect(await rest(page)).toEqual({
          callbacks: 0,
          animations: 0,
          glyphAnimations: 0,
        });
      },
      { env: { ...server.env, ...sync.env } },
    );
  },
);
