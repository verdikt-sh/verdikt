import { expect, type Locator, type Page, test } from "@playwright/test";

import {
  atWideWindow,
  board,
  boardColumns,
  boardEntry,
  breadcrumb,
  expectLayoutUncovered,
  memberTask,
  myColumn,
  openBoard,
  openColleagueTask,
  selectedTaskRows,
} from "./board-screen.js";
import { withApp } from "./launch-app.js";
import { pressWithCommand } from "./new-task-screen.js";
import {
  commentComposer,
  fullPageButton,
  reader,
  tab,
  taskPanel,
} from "./reader-screen.js";
import { comeToTheFront, connectedApp } from "./server-screen.js";
import { sessionTerminal } from "./session-screen.js";
import { NORTHWIND, TestServer, type TestServerScript } from "./test-server.js";

const FAKE_TEAM = { VERDIKT_FAKE_TEAM: "60" };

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

function scripted(): TestServer {
  const server = new TestServer(test.info().outputPath("test-server"));
  server.write(NORTHWIND);
  return server;
}

async function openColleagueDocument(page: Page): Promise<void> {
  await openColleagueTask(page);
  await memberTask(page)
    .getByRole("list", { name: "Documents" })
    .getByRole("link", { name: /plan\.md/u })
    .click();
  await expect(tab(page, "plan.md")).toHaveAttribute("aria-selected", "true");
  await expect(
    reader(page, "plan.md").getByRole("heading", { level: 1, name: "Plan" }),
  ).toBeVisible();
}

function sessionsColumn(page: Page): Locator {
  return memberTask(page).getByRole("region", { name: "Sessions" });
}

function withTeam(
  server: TestServer,
  use: (page: Page) => Promise<void>,
): Promise<void> {
  return withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      await use(await connectedApp(app, "light"));
    },
    { env: { ...server.env, ...FAKE_TEAM } },
  );
}

test("the Board opens from the sidebar with my column first, then a column per colleague", async () => {
  const server = scripted();
  await withTeam(server, async (page) => {
    await openBoard(page);

    await expect(boardEntry(page)).toHaveAttribute("aria-current", "page");
    await expect(boardColumns(page).first()).toHaveAttribute(
      "aria-label",
      /\(you\)$/u,
    );
    expect(await boardColumns(page).count()).toBeGreaterThan(1);
    await expect(myColumn(page).getByRole("link").first()).toHaveAttribute(
      "href",
      /\/tasks\/[0-9a-f-]{36}$/u,
    );
    await expect(
      boardColumns(page).nth(1).getByRole("link").first(),
    ).toHaveAttribute("href", /\/board\/tasks\/[0-9a-f-]{36}$/u);
  });
});

test("leaving Settings goes back to the Board or to the colleague's task it was opened from", async () => {
  const server = scripted();
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await connectedApp(app, "light");
      await openBoard(page);
      await pressWithCommand(app, ",");
      await page.getByRole("link", { name: "Shortcuts" }).click();
      await page.keyboard.press("Escape");
      await expect(boardColumns(page).first()).toBeVisible();

      await openColleagueTask(page);
      const task = page.url();
      await pressWithCommand(app, ",");
      await page.getByRole("link", { name: "Agents" }).click();
      await page.getByRole("link", { name: "Back to app" }).click();
      await expect(page).toHaveURL(task);
      await expect(memberTask(page)).toBeVisible();
    },
    { env: { ...server.env, ...FAKE_TEAM } },
  );
});

test("the Board says no task is there yet while nobody in the organization has one", async () => {
  const server = scripted();
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await connectedApp(app, "light");
      await page.getByRole("link", { name: "Back to app" }).click();
      await boardEntry(page).click();

      await expect(board(page).getByText("No tasks yet")).toBeVisible();
      await expect(board(page)).toContainText(
        "one column per person, as soon as someone in the organization creates one",
      );
      await expect(boardColumns(page)).toHaveCount(0);
    },
    { env: server.env },
  );
});

for (const { script, says } of [
  {
    script: APP_TOO_OLD,
    says: "this version of Verdikt can no longer talk to it",
  },
  { script: SERVER_TOO_OLD, says: "that server is too old for this Verdikt" },
]) {
  test(`the Board says it is paused when ${says}`, async () => {
    const server = scripted();
    await withTeam(server, async (page) => {
      await openBoard(page);

      server.write(script);
      await comeToTheFront(page);

      await expect(board(page).getByText("Board is paused")).toBeVisible();
      await expect(board(page)).toContainText(says);
      await expect(boardColumns(page)).toHaveCount(0);
    });
  });
}

test("a colleague's card opens their task read only, with a column for my sessions and no terminal", async () => {
  const server = scripted();
  await withTeam(server, async (page) => {
    await openColleagueTask(page);

    const task = memberTask(page);
    await expect(task.getByText("Read only", { exact: true })).toBeVisible();
    await expect(task.getByRole("heading", { level: 1 })).toBeVisible();
    await expect(sessionsColumn(page).getByRole("listitem")).toHaveCount(0);
    await expect(sessionTerminal(page)).toHaveCount(0);
    await expect(selectedTaskRows(page)).toHaveCount(0);

    await task.getByRole("link", { name: "List" }).click();
    await expect(page).toHaveURL(/\?view=list$/u);

    await breadcrumb(page).getByRole("link", { name: "Board" }).click();
    await expect(boardEntry(page)).toHaveAttribute("aria-current", "page");
  });
});

for (const { script, says } of [
  {
    script: APP_TOO_OLD,
    says: "this version of Verdikt can no longer talk to it",
  },
  { script: SERVER_TOO_OLD, says: "that server is too old for this Verdikt" },
]) {
  test(`a colleague's task says it is paused when ${says}`, async () => {
    const server = scripted();
    await withTeam(server, async (page) => {
      await openColleagueTask(page);

      server.write(script);
      await comeToTheFront(page);

      await expect(
        memberTask(page).getByText(/s task is paused$/u),
      ).toBeVisible();
      await expect(memberTask(page)).toContainText(says);
      await expect(breadcrumb(page)).toBeVisible();
    });
  });
}

test("a colleague's document opens in the reader read only, in the panel and in the full page", async () => {
  const server = scripted();
  await withTeam(server, async (page) => {
    await openColleagueDocument(page);

    const title = await memberTask(page)
      .getByRole("heading", { name: "Documents", exact: true })
      .boundingBox();
    const layout = await memberTask(page)
      .getByRole("link", { name: "List" })
      .boundingBox();
    expect(layout?.y).toBeLessThan((title?.y ?? 0) + (title?.height ?? 0));

    await expectLayoutUncovered(memberTask(page), sessionsColumn(page));
    await atWideWindow(page, () =>
      expectLayoutUncovered(memberTask(page), sessionsColumn(page)),
    );

    const panel = taskPanel(page);
    await expect(
      panel.getByRole("img", { name: /^From .+'s session · Read only$/u }),
    ).toBeVisible();
    await expect(panel.getByRole("button", { name: /^Open in/u })).toHaveCount(
      0,
    );

    await panel.getByRole("button", { name: "Open a file" }).click();
    const files = page.getByRole("dialog", { name: "Files of the task" });
    await expect(files.getByRole("list", { name: "Artifacts" })).toContainText(
      "plan.md",
    );
    await page.keyboard.press("Escape");

    await fullPageButton(page).click();
    await expect(fullPageButton(page)).toHaveAttribute("aria-pressed", "true");
    await expect(
      reader(page, "plan.md").getByRole("heading", { level: 1, name: "Plan" }),
    ).toBeVisible();
  });
});

test("a colleague's document shows the paused state while sharing is paused, and comes back without a reload when it ends", async () => {
  const server = scripted();
  await withTeam(server, async (page) => {
    await openColleagueDocument(page);
    const url = page.url();

    server.write(APP_TOO_OLD);
    await comeToTheFront(page);

    await expect(
      memberTask(page).getByText(/s task is paused$/u),
    ).toBeVisible();
    await expect(
      taskPanel(page).getByText(/s document is paused$/u),
    ).toBeVisible();
    await expect(taskPanel(page)).toContainText(
      "this version of Verdikt can no longer talk to it",
    );
    await expect(reader(page, "plan.md")).toHaveCount(0);
    await expect(
      taskPanel(page).getByRole("article", { name: /^Comment thread on/u }),
    ).toHaveCount(0);
    await expect(commentComposer(page)).toHaveCount(0);

    server.write(NORTHWIND);
    await comeToTheFront(page);

    await expect(memberTask(page).getByText(/s task is paused$/u)).toHaveCount(
      0,
    );
    await expect(tab(page, "plan.md")).toHaveAttribute("aria-selected", "true");
    await expect(
      reader(page, "plan.md").getByRole("heading", { level: 1, name: "Plan" }),
    ).toBeVisible();
    await expect(
      taskPanel(page).getByText(/s document is paused$/u),
    ).toHaveCount(0);
    expect(page.url()).toBe(url);
  });
});
