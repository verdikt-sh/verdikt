import { type ElectronApplication, expect, test } from "@playwright/test";

import { withApp } from "./launch-app.js";
import {
  addGitRepository,
  openNewTask,
  openTaskWork,
  submitSession,
} from "./new-task-screen.js";
import { repoWithoutLaunch, type ScriptRepo } from "./script-tasks.js";
import { comeBackToTheApp, typeHook } from "./session-status-screen.js";
import { expectTerminalText } from "./terminal-screen.js";

const TITLE = "Fix the login";
const ANSWER = "I changed the **redirect** after sign-in.";
const PLAIN_ANSWER = "I changed the redirect after sign-in.";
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
