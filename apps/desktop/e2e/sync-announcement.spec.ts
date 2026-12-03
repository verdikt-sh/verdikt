import { readdirSync } from "node:fs";
import { extname } from "node:path";

import {
  type ElectronApplication,
  expect,
  type Locator,
  type Page,
  test,
} from "@playwright/test";
import { expectNoAccessibilityViolations } from "@repo/e2e/accessibility";

import { openDocument } from "./comments-screen.js";
import { cleanCreatedTasks, createTask } from "./created-task.js";
import {
  createCommentThreads,
  installHostClientProbe,
  probedDocumentPath,
} from "./host-client-probe.js";
import { withApp } from "./launch-app.js";
import { fakeClaude } from "./new-task-screen.js";
import { commentThread, writeTaskDocument } from "./reader-screen.js";
import {
  appLink,
  followLink,
  joinScreen,
  openApp,
  openOrganization,
  publicScheme,
  type Theme,
  tokenColor,
} from "./server-screen.js";
import { taskRow } from "./session-status-screen.js";
import { NORTHWIND, TestServer, type TestServerScript } from "./test-server.js";

const ANNOUNCED = "Connecting shares what is already on this device";
const ONLY_COPY = "The only copy of your work is on this device.";
const STAYS =
  "Your conversations are copied to the server unless its administrator turned that off. Verdikt shows them to no other member; they hold what your agents read and ran. No other code or terminal output leaves this device.";
const LIVE = "Fix the login";
const ARCHIVED = "Ship the export";
const QUOTES = ["We throttle every token by key.", "Then we ship it."];
const PLAN = ["# The plan", "", ...QUOTES.flatMap((quote) => [quote, ""])].join(
  "\n",
);

const SCRIPT: TestServerScript = {
  ...NORTHWIND,
  links: [
    {
      token: "join",
      kind: "invitation",
      state: "valid",
      invitedBy: "Léa Moreau",
      email: "sam@northwind.dev",
    },
    {
      token: "used",
      kind: "invitation",
      state: "used",
      invitedBy: null,
      email: null,
    },
  ],
};

test.afterEach(() => {
  cleanCreatedTasks();
});

function announcement(page: Page): Locator {
  return page.getByRole("note", { name: ANNOUNCED });
}

function documentsIn(folder: string): number {
  return readdirSync(folder, { withFileTypes: true }).filter(
    (entry) =>
      entry.isFile() &&
      [".md", ".html"].includes(extname(entry.name).toLowerCase()),
  ).length;
}

async function archive(page: Page, title: string): Promise<void> {
  await taskRow(page, title).click({ button: "right" });
  await page
    .getByRole("menu")
    .getByRole("menuitem", { name: "Archive" })
    .click();
  await page
    .getByRole("dialog", { name: `Archive task “${title}”?` })
    .getByRole("button", { name: /^Archive/u })
    .click();
  await expect(taskRow(page, title)).toHaveCount(0);
}

async function openLink(
  app: ElectronApplication,
  page: Page,
  token: string,
): Promise<void> {
  expect(
    await followLink(app, appLink({ scheme: await publicScheme(app), token })),
  ).toBe(true);
  await expect(joinScreen(page)).toBeVisible();
}

function withNorthwind(
  use: (app: ElectronApplication) => Promise<void>,
): Promise<void> {
  const server = new TestServer(test.info().outputPath("test-server"));
  server.write(SCRIPT);
  return withApp(test.info().outputPath("user-data"), use, {
    env: { ...fakeClaude(), ...server.env },
  });
}

test("Connect and Join announce the tasks, documents and comments already on this device", async () => {
  await withNorthwind(async (app) => {
    const page = await app.firstWindow();
    const live = await createTask(app, page, LIVE);
    writeTaskDocument(live.taskFolder, "plan.md", PLAN);
    writeTaskDocument(live.taskFolder, "review.html", "<h1>Review</h1>");
    writeTaskDocument(live.taskFolder, "notes.txt", "not a document");
    await installHostClientProbe(page, test.info().outputPath("probe"));
    let path = "";
    await expect
      .poll(async () => {
        path = await probedDocumentPath(page, live.taskId, "plan.md").catch(
          () => "",
        );
        return path;
      })
      .not.toBe("");
    await createCommentThreads(page, {
      taskId: live.taskId,
      path,
      quotes: QUOTES,
    });
    const archived = await createTask(app, page, ARCHIVED, {
      repo: live.repo,
    });
    writeTaskDocument(archived.taskFolder, "brief.md", "# Brief");
    const archivedDocuments = documentsIn(archived.taskFolder);
    await archive(page, ARCHIVED);
    const documents = documentsIn(live.taskFolder) + archivedDocuments;
    const shared = `Your 2 tasks, their ${String(documents)} documents and 2 comments go to the server`;

    await openOrganization(app, page);

    await expect(announcement(page)).toContainText(
      `${shared} and become visible to everyone in the organization. ${STAYS}`,
    );

    await openLink(app, page, "join");

    await expect(
      joinScreen(page).getByRole("note", { name: ANNOUNCED }),
    ).toContainText(
      `${shared} and become visible to everyone in Northwind. ${STAYS}`,
    );
    const confirm = await page.getByLabel("Confirm password").boundingBox();
    const box = await announcement(page).boundingBox();
    const join = await page
      .getByRole("button", { name: /^Create password and join/u })
      .boundingBox();
    expect(box?.y ?? 0).toBeGreaterThan(confirm?.y ?? 0);
    expect(join?.y ?? 0).toBeGreaterThan(box?.y ?? 0);
  });
});

test("a used invitation announces nothing", async () => {
  await withNorthwind(async (app) => {
    const page = await app.firstWindow();
    await openLink(app, page, "used");

    await expect(
      page.getByRole("heading", { name: "This invitation was already used" }),
    ).toBeVisible();
    await expect(announcement(page)).toHaveCount(0);
  });
});

test("in solo, a document offers no Copy link and shows my own comments", async () => {
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await app.firstWindow();
      const { taskId, taskFolder } = await createTask(app, page, LIVE);
      writeTaskDocument(taskFolder, "plan.md", PLAN);
      await installHostClientProbe(page, test.info().outputPath("probe"));
      let path = "";
      await expect
        .poll(async () => {
          path = await probedDocumentPath(page, taskId, "plan.md").catch(
            () => "",
          );
          return path;
        })
        .not.toBe("");
      await createCommentThreads(page, { taskId, path, quotes: QUOTES });

      const shown = await openDocument(page, "plan.md");

      for (const quote of QUOTES) {
        await shown
          .locator("[data-block]")
          .filter({ hasText: quote })
          .getByRole("button", { name: "1 comment on this passage" })
          .click();
        await expect(commentThread(page, quote)).toBeVisible();
      }
      await expect(page.getByText("Copy link", { exact: true })).toHaveCount(0);
      await expect(
        page.getByRole("button", { name: /Copy link/u }),
      ).toHaveCount(0);
    },
    { env: fakeClaude() },
  );
});

for (const theme of ["light", "dark"] satisfies Theme[]) {
  test(`settings-solo warns of the only copy above the Connect form, which announces what connecting shares, in the ${theme} theme`, async () => {
    await withApp(test.info().outputPath("user-data"), async (app) => {
      const page = await openApp(app, theme);
      await openOrganization(app, page);

      const notice = page.getByRole("note", { name: ONLY_COPY });
      await expect(notice).toContainText(
        "Export it from time to time, or connect to a server.",
      );
      await expect(notice.getByRole("button")).toHaveCount(1);
      await expect(
        notice.getByRole("button", { name: "Export a copy" }),
      ).toBeVisible();
      await expect(notice).toHaveCSS("border-radius", "8px");
      await expect(notice.getByText(ONLY_COPY)).toHaveCSS(
        "font-size",
        "12.5px",
      );
      const heading = page.getByRole("heading", {
        name: "Connect with an existing account",
      });
      const noticeBox = await notice.boundingBox();
      const headingBox = await heading.boundingBox();
      expect(headingBox?.y ?? 0).toBeGreaterThan(noticeBox?.y ?? 0);

      await expect(announcement(page)).toContainText(
        `What you make from now on goes to the server and becomes visible to everyone in the organization. ${STAYS}`,
      );
      await expect(announcement(page)).toHaveCSS("border-radius", "8px");
      await expect(announcement(page).getByText(ANNOUNCED)).toHaveCSS(
        "font-size",
        "12.5px",
      );
      await expect(announcement(page).getByText(ANNOUNCED)).toHaveCSS(
        "line-height",
        "18px",
      );
      await expect(announcement(page).locator("svg")).toHaveCSS(
        "color",
        await tokenColor(page, "var(--info)"),
      );
      const password = await page.getByLabel("Password").boundingBox();
      const box = await announcement(page).boundingBox();
      const button = await page
        .getByRole("button", { name: /^Connect\b/u })
        .boundingBox();
      expect(box?.y ?? 0).toBeGreaterThan(password?.y ?? 0);
      expect(button?.y ?? 0).toBeGreaterThan(box?.y ?? 0);
      await expectNoAccessibilityViolations(page, { electron: true });
    });
  });
}
