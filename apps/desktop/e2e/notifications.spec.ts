import { randomUUID } from "node:crypto";

import { type ElectronApplication, expect, test } from "@playwright/test";

import { withApp } from "./launch-app.js";
import {
  addGitRepository,
  openNewTask,
  openTaskWork,
  submitSession,
} from "./new-task-screen.js";
import {
  connectTo,
  joinAnotherOrganization,
  ORGANIZATION,
  type RealServer,
  useRealPostgres,
  withRealServer,
} from "./real-server.js";
import { repoWithoutLaunch, type ScriptRepo } from "./script-tasks.js";
import {
  openApp,
  openOrganization,
  openSpaceMenu,
  sidebar,
} from "./server-screen.js";
import { comeBackToTheApp, typeHook } from "./session-status-screen.js";
import { leaveSettings, OWNER } from "./sync-screen.js";
import { expectTerminalText } from "./terminal-screen.js";

const TITLE = "Fix the login";
const ANSWER = "I changed the **redirect** after sign-in.";
const PLAIN_ANSWER = "I changed the redirect after sign-in.";
const TWO_SERVERS = 180_000;
const SHOWN = "__verdiktShownNotifications";

type Shown = {
  title: string;
  subtitle: string;
  body: string;
  silent: boolean;
};

const scratch: ScriptRepo[] = [];

test.afterEach(() => {
  for (const made of scratch.splice(0)) made.remove();
});

async function catchSystemNotifications(
  app: ElectronApplication,
): Promise<void> {
  await app.evaluate(({ BrowserWindow, Notification }, key) => {
    for (const window of BrowserWindow.getAllWindows()) {
      window.isFocused = () => false;
    }
    const shown: unknown[] = [];
    Reflect.set(globalThis, key, shown);
    Notification.prototype.show = function show(this: Notification): void {
      shown.push(this);
    };
  }, SHOWN);
}

function systemNotifications(app: ElectronApplication): Promise<Shown[]> {
  return app.evaluate((_electron, key) => {
    const shown = Reflect.get(globalThis, key) as Electron.Notification[];
    return shown.map((one) => ({
      title: one.title,
      subtitle: one.subtitle,
      body: one.body,
      silent: one.silent,
    }));
  }, SHOWN);
}

function clickSystemNotification(
  app: ElectronApplication,
  index: number,
): Promise<void> {
  return app.evaluate(
    (_electron, { key, at }) => {
      const shown = Reflect.get(globalThis, key) as Electron.Notification[];
      shown[at]?.emit("click");
    },
    { key: SHOWN, at: index },
  );
}

test("a finished reply shows one system notification in plain text, whose click opens that exact session", async () => {
  await withApp(test.info().outputPath("user-data"), async (app) => {
    const page = await app.firstWindow();
    await catchSystemNotifications(app);
    const platform = repoWithoutLaunch();
    scratch.push(platform);
    await openNewTask(app, page);
    await addGitRepository(app, page, platform.root);
    const { taskId, sessionId } = await submitSession(page, TITLE);
    await expectTerminalText(page, "fake claude");
    await comeBackToTheApp(page);

    await typeHook(page, "UserPromptSubmit", { prompt: TITLE });
    await typeHook(page, "Stop", { last_assistant_message: ANSWER });

    await expect
      .poll(() => systemNotifications(app))
      .toEqual([
        process.platform === "darwin"
          ? {
              title: TITLE,
              subtitle: "Finished",
              body: PLAIN_ANSWER,
              silent: false,
            }
          : {
              title: TITLE,
              subtitle: "",
              body: `Finished\n${PLAIN_ANSWER}`,
              silent: false,
            },
      ]);

    await openTaskWork(page, taskId);
    await expect(page).toHaveURL(new RegExp(`/tasks/${taskId}/work$`, "u"));
    await clickSystemNotification(app, 0);

    await expect(page).toHaveURL(
      new RegExp(`/tasks/${taskId}/sessions/${sessionId}(?:\\?.*)?$`, "u"),
    );
    expect(await systemNotifications(app)).toHaveLength(1);
  });
});

async function writeComment(server: RealServer, token: string): Promise<void> {
  const now = new Date().toISOString();
  const row = {
    createdAt: now,
    updatedAt: now,
    deletedAt: null,
    visibility: "organization",
  };
  const taskId = randomUUID();
  const threadId = randomUUID();
  await server.pushAs(token, randomUUID(), [
    {
      id: 1,
      name: "task.save",
      args: {
        ...row,
        id: taskId,
        title: TITLE,
        repoName: "platform",
        branch: null,
        position: 1,
        state: "on",
        pinned: false,
        archivedAt: null,
        archivedDocuments: null,
      },
    },
    {
      id: 2,
      name: "commentThread.save",
      args: {
        ...row,
        id: threadId,
        taskId,
        path: "docs/plan.md",
        anchor: {
          unit: "block",
          exact: "every token",
          prefix: null,
          suffix: null,
        },
        resolvedAt: null,
        resolvedBy: null,
      },
    },
    {
      id: 3,
      name: "comment.save",
      args: {
        ...row,
        id: randomUUID(),
        threadId,
        body: "Per key, or per route too?",
        editedAt: null,
      },
    },
  ]);
}

async function callStorage(
  server: RealServer,
  { token, path, body }: { token: string; path: string; body: object },
): Promise<unknown> {
  const response = await fetch(`${server.origin}/api/v1/storage/${path}`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(body),
  });
  expect(response.ok).toBe(true);
  return response.json();
}

async function limitCommentsToWhatIsStored(
  server: RealServer,
  token: string,
): Promise<void> {
  const kept = { kind: "comments", maxAgeDays: null };
  const stored = await callStorage(server, {
    token,
    path: "policy/preview",
    body: { ...kept, keep: false, maxBytes: null },
  });
  const bytes: unknown = Reflect.get(Object(stored), "bytes");
  await callStorage(server, {
    token,
    path: "policy",
    body: {
      ...kept,
      keep: true,
      maxBytes: bytes,
      confirmed: true,
      revision: 1,
    },
  });
}

test.describe("against two real servers", () => {
  useRealPostgres();

  test("the alert of an organization that is not shown opens its Insights on Storage", async () => {
    test.setTimeout(TWO_SERVERS);
    await withRealServer(async (northwind) => {
      await northwind.createOwner(OWNER);
      await withRealServer(
        async (contoso) => {
          const token = await contoso.createOwner(OWNER);
          await writeComment(contoso, token);
          await withApp(test.info().outputPath("user-data"), async (app) => {
            const page = await openApp(app, "light");
            await catchSystemNotifications(app);
            await openOrganization(app, page);
            await connectTo(page, northwind, OWNER);
            await expect(
              page.getByRole("group", { name: "Organization" }),
            ).toContainText(ORGANIZATION);
            await leaveSettings(page);
            await joinAnotherOrganization(page, contoso, {
              account: OWNER,
              shown: ORGANIZATION,
            });
            const foot = sidebar(page).locator("footer");
            await expect(
              foot.getByRole("button", { name: "Contoso" }),
            ).toBeVisible();
            const menu = await openSpaceMenu(page, "Contoso");
            await menu
              .getByRole("menuitemradio", { name: ORGANIZATION })
              .click();
            await expect(
              foot.getByRole("button", { name: ORGANIZATION }),
            ).toBeVisible();

            await limitCommentsToWhatIsStored(contoso, token);

            await expect
              .poll(async () =>
                (await systemNotifications(app)).map(({ title }) => title),
              )
              .toEqual(["Comments are at 100% of their limit"]);
            await clickSystemNotification(app, 0);

            await expect(
              foot.getByRole("button", { name: "Contoso" }),
            ).toBeVisible();
            await expect(page).toHaveURL(/insights\?tab=storage/u);
            await expect(
              page
                .getByRole("main", { name: "Insights" })
                .getByRole("tab", { name: /^Storage/u }),
            ).toHaveAttribute("aria-selected", "true");
          });
        },
        { env: { VERDIKT_ORGANIZATION_NAME: "Contoso" } },
      );
    });
  });
});
