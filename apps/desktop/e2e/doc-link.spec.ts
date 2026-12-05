import { basename, join } from "node:path";

import {
  type ElectronApplication,
  expect,
  type Locator,
  type Page,
  test,
} from "@playwright/test";

import {
  board,
  breadcrumb,
  memberTask,
  openBoard,
  openColleagueTask,
} from "./board-screen.js";
import { cleanCreatedTasks, createTask } from "./created-task.js";
import { withApp } from "./launch-app.js";
import { readLog, waitForLine } from "./log-files.js";
import { fakeClaude, openNewTask } from "./new-task-screen.js";
import {
  copiedFromMenu,
  copyButton,
  copyEntry,
  reader,
  tab,
  taskDocumentRow,
  writeTaskDocument,
} from "./reader-screen.js";
import {
  ADDRESS,
  APP_URL,
  comeToTheFront,
  commandMenu,
  connectedApp,
  docLink,
  followLink,
  pasteInCommandMenu,
  publicScheme,
} from "./server-screen.js";
import { leaveSettings } from "./sync-screen.js";
import { NORTHWIND, TestServer, type TestServerScript } from "./test-server.js";

const FAKE_TEAM = { VERDIKT_FAKE_TEAM: "60" };

const ELSEWHERE = "https://verdikt.acme-corp.io";

const NOBODYS_TASK = "0192f0a1-7c3e-7b2a-9c1d-3e4f5a6b7c8f";

const APP_TOO_OLD: TestServerScript = {
  ...NORTHWIND,
  release: "0.4.0",
  appFloor: { protocol: 2, release: "0.4.0" },
};

const SERVER_TOO_OLD: TestServerScript = {
  ...NORTHWIND,
  release: "0.0.9",
  protocol: 0,
};

const TASK_ID = /\/tasks\/([0-9a-f-]{36})/u;

test.afterEach(() => {
  cleanCreatedTasks();
});

function scripted(): TestServer {
  const server = new TestServer(test.info().outputPath("test-server"));
  server.write(NORTHWIND);
  return server;
}

function launchScheme(): string {
  return process.env.VERDIKT_E2E_EXECUTABLE === undefined
    ? "verdikt-dev"
    : "verdikt-test";
}

function toast(page: Page, text: string): Locator {
  return page.locator("[data-sonner-toast]").filter({ hasText: text });
}

function linkEntry(page: Page): Locator {
  return copyEntry(page, "Copy link");
}

function clipboardText(app: ElectronApplication): Promise<string> {
  return app.evaluate(({ clipboard }) => clipboard.readText());
}

async function copiesItsLink(
  app: ElectronApplication,
  page: Page,
  link: string,
): Promise<void> {
  expect(await copiedFromMenu(app, page, "Copy link")).toBe(link);
  await expect(toast(page, "Link copied")).toHaveCount(0);
}

function taskIdIn(url: string): string {
  return TASK_ID.exec(url)?.[1] ?? "";
}

async function follow(
  app: ElectronApplication,
  link: { server?: string; taskId: string; path: string },
): Promise<void> {
  expect(
    await followLink(
      app,
      docLink({ scheme: await publicScheme(app), ...link }),
    ),
  ).toBe(true);
}

async function refusedInCommandMenu(
  app: ElectronApplication,
  page: Page,
  refused: { link: string; name: string; why: string },
): Promise<void> {
  const url = page.url();
  const group = await pasteInCommandMenu(app, page, refused.link);

  const row = group.getByRole("option");
  await expect(row).toHaveCount(1);
  await expect(row).toHaveAttribute("aria-disabled", "true");
  await expect(row).toContainText(refused.name);
  await expect(row).toContainText(refused.why);
  await expect(
    commandMenu(page).getByText("A pasted Verdikt link opens its document"),
  ).toBeVisible();
  await page.keyboard.press("Enter");
  await expect(commandMenu(page)).toBeVisible();
  expect(page.url()).toBe(url);
}

function withServer(
  server: TestServer,
  use: (app: ElectronApplication, page: Page) => Promise<void>,
  env: Record<string, string> = {},
): Promise<void> {
  return withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      await use(app, await connectedApp(app, "light"));
    },
    { env: { ...server.env, ...FAKE_TEAM, ...env } },
  );
}

test.describe("a document link", () => {
  test("opens a colleague's document read only, and logs neither its task nor its path", async () => {
    const server = scripted();
    await withServer(server, async (app, page) => {
      await openColleagueTask(page);
      const taskId = taskIdIn(page.url());
      const title = await memberTask(page)
        .getByRole("heading", { level: 1 })
        .textContent();
      await breadcrumb(page).getByRole("link", { name: "Board" }).click();
      await expect(board(page)).toBeVisible();

      await follow(app, { taskId, path: "plan.md" });

      await expect(page).toHaveURL(
        new RegExp(`/board/tasks/${taskId}\\?`, "u"),
      );
      await expect(
        memberTask(page).getByRole("heading", { level: 1 }),
      ).toHaveText(title ?? "");
      await expect(
        memberTask(page).getByText("Read only", { exact: true }),
      ).toBeVisible();
      await expect(tab(page, "plan.md")).toHaveAttribute(
        "aria-selected",
        "true",
      );
      await expect(
        reader(page, "plan.md").getByRole("heading", {
          level: 1,
          name: "Plan",
        }),
      ).toBeVisible();

      const logs = join(test.info().outputPath("user-data"), "logs");
      await waitForLine(logs, {
        file: "main.log",
        match: (line) => line.msg === "deep link" && line.route === "doc",
      });
      const logged = JSON.stringify(readLog(logs, "main.log"));
      expect(logged).not.toContain(taskId);
      expect(logged).not.toContain("plan.md");
    });
  });

  test("opens a document of mine in its task, beside the agent", async () => {
    const server = scripted();
    await withServer(
      server,
      async (app, page) => {
        await leaveSettings(page);
        const created = await createTask(app, page, "Write a plan");
        writeTaskDocument(created.taskFolder, "plan.md", "# Plan\n\nMine.\n");
        await openNewTask(app, page);

        await follow(app, {
          taskId: created.taskId,
          path: `.verdikt/tasks/${basename(created.taskFolder)}/plan.md`,
        });

        await expect(page).toHaveURL(
          new RegExp(`/tasks/${created.taskId}\\?`, "u"),
        );
        await expect(tab(page, "plan.md")).toHaveAttribute(
          "aria-selected",
          "true",
        );
        await expect(
          reader(page, "plan.md").getByRole("heading", {
            level: 1,
            name: "Plan",
          }),
        ).toBeVisible();
      },
      fakeClaude(),
    );
  });

  test("from another task opens its document in front of the tabs its task kept", async () => {
    const server = scripted();
    await withServer(
      server,
      async (app, page) => {
        await leaveSettings(page);
        const created = await createTask(app, page, "Write a plan");
        writeTaskDocument(created.taskFolder, "plan.md", "# Plan\n\nMine.\n");
        writeTaskDocument(created.taskFolder, "notes.md", "# Notes\n\nMine.\n");
        await taskDocumentRow(page, "notes.md").getByRole("link").click();
        await expect(reader(page, "notes.md")).toBeVisible();
        await createTask(app, page, "Review the plan", { repo: created.repo });

        await follow(app, {
          taskId: created.taskId,
          path: `.verdikt/tasks/${basename(created.taskFolder)}/plan.md`,
        });

        await expect(page).toHaveURL(
          new RegExp(`/tasks/${created.taskId}\\?`, "u"),
        );
        await expect(tab(page, "plan.md")).toHaveAttribute(
          "aria-selected",
          "true",
        );
        await expect(tab(page, "notes.md")).toHaveAttribute(
          "aria-selected",
          "false",
        );
      },
      fakeClaude(),
    );
  });

  test("from another server answers like a link to no document, naming no server, and opens nothing", async () => {
    const server = scripted();
    await withServer(server, async (app, page) => {
      await openBoard(page);
      const url = page.url();

      await follow(app, {
        server: ELSEWHERE,
        taskId: NOBODYS_TASK,
        path: "plan.md",
      });

      const answer = toast(page, "No document at this link");
      await expect(answer).toBeVisible();
      await expect(answer).not.toContainText("acme-corp");
      await expect(answer).not.toContainText("northwind");
      await expect(page.getByRole("dialog")).toHaveCount(0);
      expect(page.url()).toBe(url);
    });
  });

  test("in solo says so in a toast naming no server, whose action leads to the organization setting", async () => {
    await withApp(test.info().outputPath("user-data"), async (app) => {
      const page = await app.firstWindow();
      await expect(page).toHaveURL(/\/new-task$/u);

      await follow(app, { taskId: NOBODYS_TASK, path: "plan.md" });

      const solo = toast(page, "Verdikt is in solo mode");
      await expect(solo).toBeVisible();
      await expect(solo).toContainText(
        "Connect to an organization to open links",
      );
      await expect(solo).not.toContainText("northwind");
      await expect(page.getByRole("dialog")).toHaveCount(0);
      await solo.getByRole("button", { name: "Open Settings" }).click();
      await expect(page).toHaveURL(`${APP_URL}settings/organization`);
    });
  });

  test("in solo, a link the app starts with says so in a toast", async () => {
    await withApp(
      test.info().outputPath("user-data"),
      async (app) => {
        const page = await app.firstWindow();

        await expect(toast(page, "Verdikt is in solo mode")).toBeVisible();
      },
      {
        args: [
          docLink({
            scheme: launchScheme(),
            taskId: NOBODYS_TASK,
            path: "plan.md",
          }),
        ],
      },
    );
  });

  test("while sharing is paused says so, and opens nothing", async () => {
    const server = scripted();
    await withServer(server, async (app, page) => {
      await openColleagueTask(page);
      const taskId = taskIdIn(page.url());
      await breadcrumb(page).getByRole("link", { name: "Board" }).click();
      server.write(APP_TOO_OLD);
      await comeToTheFront(page);
      await expect(board(page).getByText("Board is paused")).toBeVisible();
      const url = page.url();

      await follow(app, { taskId, path: "plan.md" });

      await expect(
        toast(page, "Links are paused until the versions match"),
      ).toBeVisible();
      expect(page.url()).toBe(url);
    });
  });

  test("to a document nobody has says so, and opens nothing", async () => {
    const server = scripted();
    await withServer(server, async (app, page) => {
      await openBoard(page);
      const url = page.url();

      await follow(app, { taskId: NOBODYS_TASK, path: "plan.md" });

      await expect(toast(page, "No document at this link")).toBeVisible();
      expect(page.url()).toBe(url);
    });
  });

  test("Copy link on a document of mine copies its https link", async () => {
    const server = scripted();
    await withServer(
      server,
      async (app, page) => {
        await leaveSettings(page);
        const created = await createTask(app, page, "Write a plan");
        writeTaskDocument(created.taskFolder, "plan.md", "# Plan\n\nMine.\n");
        const path = `.verdikt/tasks/${basename(created.taskFolder)}/plan.md`;
        await follow(app, { taskId: created.taskId, path });
        await expect(tab(page, "plan.md")).toHaveAttribute(
          "aria-selected",
          "true",
        );

        await copiesItsLink(
          app,
          page,
          `${ADDRESS}/d/${created.taskId}/${path}`,
        );
      },
      fakeClaude(),
    );
  });

  test("Copy link on a colleague's document of the fake team, which keeps no copy and so no path, copies its https link from the menu", async () => {
    const server = scripted();
    await withServer(server, async (app, page) => {
      await openColleagueTask(page);
      const taskId = taskIdIn(page.url());
      await follow(app, { taskId, path: "plan.md" });
      await expect(tab(page, "plan.md")).toHaveAttribute(
        "aria-selected",
        "true",
      );

      await copiesItsLink(app, page, `${ADDRESS}/d/${taskId}/plan.md`);
    });
  });

  for (const { script, reason } of [
    {
      script: APP_TOO_OLD,
      reason:
        /^Paused: update Verdikt to 0\.4\.0 or later\. See the banner\.$/u,
    },
    {
      script: SERVER_TOO_OLD,
      reason:
        /^Paused: Northwind's server needs \S+ or later\. See the banner\.$/u,
    },
  ]) {
    test(`Copy link on a document of mine is off with its reason while paused (${script.release})`, async () => {
      const server = scripted();
      await withServer(
        server,
        async (app, page) => {
          await leaveSettings(page);
          const created = await createTask(app, page, "Write a plan");
          writeTaskDocument(created.taskFolder, "plan.md", "# Plan\n\nMine.\n");
          await follow(app, {
            taskId: created.taskId,
            path: `.verdikt/tasks/${basename(created.taskFolder)}/plan.md`,
          });
          await expect(copyButton(page)).toBeVisible();

          server.write(script);
          await comeToTheFront(page);

          await copyButton(page).click();
          const entry = linkEntry(page);
          await expect(entry).toHaveAttribute("aria-disabled", "true");
          await expect(
            entry.locator('[data-slot="dropdown-menu-item-description"]'),
          ).toHaveText(reason);
          await expect(
            page.getByRole("menuitem", { name: "Copy path" }),
          ).toBeEnabled();
          const before = await clipboardText(app);
          await entry.click({ force: true });
          await expect(toast(page, "Link copied")).toHaveCount(0);
          expect(await clipboardText(app)).toBe(before);
        },
        fakeClaude(),
      );
    });
  }

  test("pasted in ⌘K shows a colleague's document alone, and Enter opens it", async () => {
    const server = scripted();
    await withServer(server, async (app, page) => {
      await openColleagueTask(page);
      const taskId = taskIdIn(page.url());
      const title = await memberTask(page)
        .getByRole("heading", { level: 1 })
        .textContent();
      await breadcrumb(page).getByRole("link", { name: "Board" }).click();
      await expect(board(page)).toBeVisible();

      const group = await pasteInCommandMenu(
        app,
        page,
        `${ADDRESS}/d/${taskId}/plan.md`,
      );

      const row = group.getByRole("option");
      await expect(row).toHaveCount(1);
      await expect(row).toContainText("plan.md");
      await expect(row).toContainText(`· ${title ?? ""}`);
      await expect(row).toContainText("Open document");
      await expect(
        commandMenu(page).getByRole("group", { name: "Go to" }),
      ).toHaveCount(0);
      await expect(
        commandMenu(page).getByText("A pasted Verdikt link opens its document"),
      ).toBeVisible();

      await page.keyboard.press("Enter");

      await expect(commandMenu(page)).toBeHidden();
      await expect(page).toHaveURL(
        new RegExp(`/board/tasks/${taskId}\\?`, "u"),
      );
      await expect(tab(page, "plan.md")).toHaveAttribute(
        "aria-selected",
        "true",
      );
    });
  });

  test("pasted in ⌘K without its scheme, a colleague's document opens by its host alone", async () => {
    const server = scripted();
    await withServer(server, async (app, page) => {
      await openColleagueTask(page);
      const taskId = taskIdIn(page.url());
      await breadcrumb(page).getByRole("link", { name: "Board" }).click();
      await expect(board(page)).toBeVisible();

      const group = await pasteInCommandMenu(
        app,
        page,
        `${new URL(ADDRESS).host}/d/${taskId}/plan.md`,
      );

      const row = group.getByRole("option");
      await expect(row).toHaveCount(1);
      await expect(row).toContainText("Open document");
      await page.keyboard.press("Enter");

      await expect(commandMenu(page)).toBeHidden();
      await expect(page).toHaveURL(
        new RegExp(`/board/tasks/${taskId}\\?`, "u"),
      );
      await expect(tab(page, "plan.md")).toHaveAttribute(
        "aria-selected",
        "true",
      );
    });
  });

  test("pasted in ⌘K from another server is searched as plain text, and opens nothing", async () => {
    const server = scripted();
    await withServer(server, async (app, page) => {
      await openBoard(page);
      const url = page.url();
      const link = `${ELSEWHERE}/d/${NOBODYS_TASK}/plan.md`;

      const group = await pasteInCommandMenu(app, page, link);

      await expect(
        commandMenu(page).getByText(`No results for “${link}”`),
      ).toBeVisible();
      await expect(group).toHaveCount(0);
      await expect(
        commandMenu(page).getByText("A pasted Verdikt link opens its document"),
      ).toHaveCount(0);
      await page.keyboard.press("Enter");
      await expect(commandMenu(page)).toBeVisible();
      expect(page.url()).toBe(url);
    });
  });

  test("pasted in ⌘K while sharing is paused says so, and opens nothing", async () => {
    const server = scripted();
    await withServer(server, async (app, page) => {
      await openColleagueTask(page);
      const taskId = taskIdIn(page.url());
      await breadcrumb(page).getByRole("link", { name: "Board" }).click();
      server.write(APP_TOO_OLD);
      await comeToTheFront(page);
      await expect(board(page).getByText("Board is paused")).toBeVisible();

      await refusedInCommandMenu(app, page, {
        link: `${ADDRESS}/d/${taskId}/plan.md`,
        name: "Links are paused until the versions match",
        why: "See the banner: sharing needs the server",
      });
    });
  });

  test("pasted in ⌘K to a document nobody has says so, and opens nothing", async () => {
    const server = scripted();
    await withServer(server, async (app, page) => {
      await openBoard(page);

      await refusedInCommandMenu(app, page, {
        link: `${ADDRESS}/d/${NOBODYS_TASK}/plan.md`,
        name: "No document at this link",
        why: "It may have been deleted, or its task archived",
      });
    });
  });

  test("pasted in ⌘K in solo says so, naming no server", async () => {
    await withApp(test.info().outputPath("user-data"), async (app) => {
      const page = await app.firstWindow();
      await expect(page).toHaveURL(/\/new-task$/u);

      await refusedInCommandMenu(app, page, {
        link: `${ADDRESS}/d/${NOBODYS_TASK}/plan.md`,
        name: "Verdikt is in solo mode",
        why: "Connect to an organization to open links",
      });
      await expect(commandMenu(page)).not.toContainText("northwind");
    });
  });
});
