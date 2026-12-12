import { randomUUID } from "node:crypto";

import { expect, test } from "@playwright/test";

import { cleanCreatedTasks, createTask } from "./created-task.js";
import { firstWindowSeenBy } from "./first-document.js";
import { withApp } from "./launch-app.js";
import {
  connectTo,
  type RealServer,
  useRealPostgres,
  withRealServer,
} from "./real-server.js";
import { openApp, openOrganization, sidebar } from "./server-screen.js";
import { showTaskView } from "./session-status-screen.js";
import {
  argsOf,
  leaveSettings,
  OWNER,
  rowsOf,
  syncStatus,
} from "./sync-screen.js";

const TITLE = "Throttle the tokens";
const RENAMED = "Throttle the tokens per key";
const OTHER_MAC = randomUUID();
const OTHER_TASKS = 1_500;
const PAGE = 100;
const PULLS_A_LOT = 240_000;
const WATCHED = "syncedBeforeRenamed";

useRealPostgres();

test.afterEach(() => {
  cleanCreatedTasks();
});

async function workElsewhere(server: RealServer): Promise<void> {
  const [task] = rowsOf(await server.dump(), "task");
  if (task === undefined) {
    throw new Error("the server holds no task to copy");
  }
  const token = await server.signIn(OWNER);
  const saved = (id: number, args: Record<string, unknown>) => ({
    id,
    name: "task.save",
    args: { ...argsOf(task), ...args, updatedAt: new Date().toISOString() },
  });
  for (let first = 1; first <= OTHER_TASKS; first += PAGE) {
    await server.pushAs(
      token,
      OTHER_MAC,
      Array.from({ length: PAGE }, (_unused, index) =>
        saved(first + index, {
          id: randomUUID(),
          title: `Other task ${String(first + index)}`,
        }),
      ),
    );
  }
  await server.pushAs(token, OTHER_MAC, [
    saved(OTHER_TASKS + 1, { title: RENAMED }),
  ]);
}

type Watched = Window & { syncedBeforeRenamed?: boolean };

function watchSyncedBeforeRenamed(renamed: string): void {
  const watched: Watched = window;
  watched.syncedBeforeRenamed = false;
  const sample = (): void => {
    const synced = document.querySelector('[data-sync="synced"]') !== null;
    const shown =
      document.querySelector("body")?.innerText.includes(renamed) ?? false;
    if (synced && !shown) {
      watched.syncedBeforeRenamed = true;
    }
    if (!shown || !synced) {
      requestAnimationFrame(sample);
    }
  };
  sample();
}

function syncedBeforeRenamed(): boolean {
  const watched: Watched = window;
  return watched.syncedBeforeRenamed ?? true;
}

test("after it connects again, the sidebar's foot says Synced only once this device pulled what another Mac pushed meanwhile", async () => {
  test.setTimeout(PULLS_A_LOT);
  await withRealServer(async (server) => {
    await server.createOwner(OWNER);
    const userData = test.info().outputPath("user-data");
    await withApp(userData, async (app) => {
      const page = await openApp(app, "light");
      await openOrganization(app, page);
      await connectTo(page, server, OWNER);
      await leaveSettings(page);
      await expect(syncStatus(page)).toHaveText("Synced");
      await createTask(app, page, TITLE);
      await expect
        .poll(async () => rowsOf(await server.dump(), "task").length)
        .toBe(1);
      await showTaskView(page, TITLE);
      await page.getByRole("button", { name: "Turn off", exact: true }).click();
      await expect
        .poll(async () =>
          rowsOf(await server.dump(), "task").map(({ state }) => state),
        )
        .toEqual(["off"]);
      await expect(syncStatus(page)).toHaveText("Synced");
    });

    await workElsewhere(server);

    await withApp(userData, async (app) => {
      const page = await firstWindowSeenBy(app, {
        mark: WATCHED,
        install: (opened) =>
          opened.addInitScript(watchSyncedBeforeRenamed, RENAMED),
      });
      await expect(syncStatus(page)).toHaveText("Synced", {
        timeout: PULLS_A_LOT,
      });
      await expect(
        sidebar(page).getByText(RENAMED, { exact: true }),
      ).toBeVisible();
      expect(await page.evaluate(syncedBeforeRenamed)).toBe(false);
    });
  });
});
