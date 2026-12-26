import { expect, test } from "@playwright/test";

import { TIMING_TAG, withApp } from "./launch-app.js";
import {
  longTasksSeen,
  recordLongTasks,
  watchLongTasks,
} from "./long-tasks.js";
import { connectTo, useRealPostgres, withRealServer } from "./real-server.js";
import { seedArchivedTasks } from "./seed-tasks.js";
import { openApp, openOrganization } from "./server-screen.js";
import {
  leaveSettings,
  memberOf,
  organisationOf,
  OWNER,
  rowsOf,
  syncStatus,
} from "./sync-screen.js";

const TASKS = 1000;
const UPLOADS_A_THOUSAND = 240_000;

useRealPostgres();

test(
  "the first upload of 1000 tasks to a real server, its long tasks recorded",
  { tag: TIMING_TAG },
  async () => {
    test.setTimeout(UPLOADS_A_THOUSAND);
    await withRealServer(async (server) => {
      await server.createOwner(OWNER);
      const userData = test.info().outputPath("user-data");
      await withApp(userData, async (app) => {
        await openApp(app, "light");
      });
      const organisation = await server.dump();
      seedArchivedTasks(userData, {
        count: TASKS,
        titleOf: (index) => `Archived task ${String(index + 1)}`,
        writtenIn: {
          orgId: organisationOf(organisation),
          owner: memberOf(organisation, OWNER.email),
        },
      });

      await withApp(userData, async (app) => {
        const page = await openApp(app, "light");
        await openOrganization(app, page);
        await watchLongTasks(page);
        await connectTo(page, server, OWNER);
        await expect(
          page.getByLabel("Organization", { exact: true }),
        ).toBeVisible();
        await leaveSettings(page);
        await expect(syncStatus(page)).toHaveText("Synced", {
          timeout: UPLOADS_A_THOUSAND / 2,
        });

        recordLongTasks(
          "First upload of 1,000 tasks to a real server",
          await longTasksSeen(page),
        );
      });

      expect(rowsOf(await server.dump(), "task")).toHaveLength(TASKS);
    });
  },
);
