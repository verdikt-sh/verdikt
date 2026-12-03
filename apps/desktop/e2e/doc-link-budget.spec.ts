import { expect, type Page, test } from "@playwright/test";

import { breadcrumb, memberTask, openColleagueTask } from "./board-screen.js";
import { hostCalls, watchHostCalls } from "./host-calls.js";
import { TIMING_TAG, withApp } from "./launch-app.js";
import { tab } from "./reader-screen.js";
import {
  connect,
  docLink,
  followLink,
  openOrganization,
  publicScheme,
} from "./server-screen.js";
import { NORTHWIND, TestServer } from "./test-server.js";

const FAKE_TEAM = { VERDIKT_FAKE_TEAM: "60" };
const HELD = "team.readDocument";
const WAITS_FOR_THE_END = /\.watch/u;
const TASK_ID = /\/board\/tasks\/([0-9a-f-]{36})/u;

async function waitingCalls(page: Page): Promise<string[]> {
  return (await hostCalls(page))
    .filter(
      (call) =>
        call.answeredAt === null &&
        call.procedure !== HELD &&
        !WAITS_FOR_THE_END.test(call.procedure),
    )
    .map((call) => call.procedure);
}

test(
  "a colleague's task opens from a document link without waiting for the document",
  { tag: TIMING_TAG },
  async () => {
    const server = new TestServer(test.info().outputPath("test-server"));
    server.write(NORTHWIND);
    await withApp(
      test.info().outputPath("user-data"),
      async (app) => {
        const page = await watchHostCalls(app, { hold: [HELD] });
        await openOrganization(app, page);
        await connect(page);
        await openColleagueTask(page);
        const taskId = TASK_ID.exec(page.url())?.[1] ?? "";
        await breadcrumb(page).getByRole("link", { name: "Board" }).click();

        expect(
          await followLink(
            app,
            docLink({
              scheme: await publicScheme(app),
              taskId,
              path: "plan.md",
            }),
          ),
        ).toBe(true);

        await expect(page).toHaveURL(
          new RegExp(`/board/tasks/${taskId}\\?`, "u"),
        );
        await expect(
          memberTask(page).getByRole("heading", { level: 1 }),
        ).toBeVisible();
        await expect(tab(page, "plan.md")).toHaveAttribute(
          "aria-selected",
          "true",
        );
        await expect.poll(() => waitingCalls(page)).toEqual([]);
      },
      { env: { ...server.env, ...FAKE_TEAM } },
    );
  },
);
