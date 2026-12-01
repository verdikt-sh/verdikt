import { rmSync } from "node:fs";

import { expect, type Page, test } from "@playwright/test";

import { prepareTestHome } from "../../../scripts/test-env/isolated-env.mts";
import { cleanCreatedTasks, createTask } from "./created-task.js";
import { type TestHome, withApp } from "./launch-app.js";
import { fakeClaude, scanBothThemes } from "./new-task-screen.js";
import {
  agentToolWrites,
  backToClaude,
  foundFiles,
  reader,
  searchFiles,
  tab,
  taskDocumentList,
  taskDocumentRow,
  taskPanel,
  writeWorktreeFile,
} from "./reader-screen.js";
import { reopenApp } from "./server-screen.js";

const WINDOW = { width: 1440, height: 900 };

const RATE_LIMITS = "# Rate limits\n\nOne bucket per key.\n";

const ADDED = "docs/rate-limits.md";

const OTHER = "docs/other.md";

const OFFERS = "Written outside the task folder";

let home: TestHome | null = null;

test.afterEach(() => {
  cleanCreatedTasks();
  if (home !== null) {
    rmSync(home.home, { recursive: true, force: true });
    home = null;
  }
});

function artifactsTitle(page: Page) {
  return taskPanel(page)
    .getByRole("presentation")
    .filter({ hasText: /^Artifacts/u });
}

function addButton(page: Page) {
  return taskPanel(page).getByRole("button", { name: "Add to artifacts" });
}

function offers(page: Page) {
  return taskPanel(page).getByRole("list", { name: OFFERS });
}

function offersTitle(page: Page) {
  return taskPanel(page)
    .getByRole("presentation")
    .filter({ hasText: new RegExp(`^${OFFERS}`, "u") });
}

function offer(page: Page, path: string) {
  return offers(page).getByRole("listitem", { name: path });
}

async function openBySearch(page: Page): Promise<void> {
  await searchFiles(taskPanel(page)).fill("rate-limits");
  await foundFiles(taskPanel(page))
    .getByRole("option")
    .filter({ hasText: "rate-limits.md" })
    .click();
  await expect(reader(page, "rate-limits.md")).toBeVisible();
}

async function closeTheTab(page: Page): Promise<void> {
  await tab(page, "rate-limits.md").focus();
  await page.keyboard.press("Delete");
  await expect(tab(page, "rate-limits.md")).toBeHidden();
  await expect(searchFiles(taskPanel(page))).toBeVisible();
}

async function addFromHeader(page: Page): Promise<void> {
  await addButton(page).click();
  await expect(
    page.getByText(`${ADDED} stays where it is`, { exact: true }),
  ).toBeVisible();
  await expect(taskPanel(page).getByText("Added to artifacts")).toBeVisible();
  await expect(addButton(page)).toBeHidden();
}

test("a .md of the worktree added from the reader's header is listed with its folder, in the task view too, and Undo takes it back out", async () => {
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await app.firstWindow();
      await page.setViewportSize(WINDOW);
      const { worktree, taskId } = await createTask(app, page, "Rate limit");
      writeWorktreeFile(worktree, ADDED, RATE_LIMITS);
      await expect(artifactsTitle(page)).toHaveText("Artifacts0");
      await openBySearch(page);
      await expect(taskPanel(page).getByText("In the worktree")).toBeVisible();

      await addFromHeader(page);
      await page.getByRole("button", { name: "Undo" }).click();
      await expect(addButton(page)).toBeVisible();
      await expect(taskPanel(page).getByText("In the worktree")).toBeVisible();

      await addFromHeader(page);
      await closeTheTab(page);
      const first = taskDocumentList(page).getByRole("listitem").first();
      await expect(first).toContainText("rate-limits.md");
      await expect(first).toContainText("docs");
      await expect(artifactsTitle(page)).toHaveText("Artifacts1");

      await page.goto(new URL(`/tasks/${taskId}`, page.url()).toString());
      const documents = page.getByRole("list", { name: "Documents" });
      await expect(documents.getByRole("listitem")).toHaveCount(2);
      await expect(documents).toContainText("Rate limits");
    },
    { env: fakeClaude() },
  );
});

test("a file added to the artifacts is still listed after the app starts again", async () => {
  const userData = test.info().outputPath("user-data");
  const testHome = prepareTestHome();
  home = testHome;
  const options = { env: fakeClaude(), home: testHome };
  const work = await withApp(
    userData,
    async (app) => {
      const page = await app.firstWindow();
      await page.setViewportSize(WINDOW);
      const { worktree } = await createTask(app, page, "Rate limit");
      writeWorktreeFile(worktree, ADDED, RATE_LIMITS);
      await openBySearch(page);
      await addFromHeader(page);
      await closeTheTab(page);
      await expect(taskDocumentRow(page, "rate-limits.md")).toBeVisible();
      return page.url();
    },
    options,
  );

  await withApp(
    userData,
    async (app) => {
      const page = await reopenApp(app);
      await page.setViewportSize(WINDOW);
      await page.goto(work);
      await expect(taskDocumentRow(page, "rate-limits.md")).toContainText(
        "docs",
      );
      await expect(artifactsTitle(page)).toHaveText("Artifacts1");
    },
    options,
  );
});

test("a .md a session writes outside the task folder is offered under the list, and the user adds it, takes it back, or dismisses it for good", async () => {
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await app.firstWindow();
      await page.setViewportSize(WINDOW);
      const created = await createTask(app, page, "Rate limit");
      await backToClaude(page, created);
      await expect(artifactsTitle(page)).toHaveText("Artifacts0");

      await agentToolWrites(page, ADDED);

      await expect(offersTitle(page)).toHaveText(`${OFFERS}1`);
      const card = offer(page, ADDED);
      await expect(card).toContainText("rate-limits.md");
      await expect(card).toContainText("docs");
      await expect(card).toContainText("Not an artifact yet");
      await scanBothThemes(page);

      await searchFiles(taskPanel(page)).fill("rate");
      await expect(offers(page)).toBeHidden();
      await searchFiles(taskPanel(page)).fill("");
      await expect(card).toBeVisible();

      await card.getByRole("link", { name: /rate-limits\.md/u }).click();
      await expect(reader(page, "rate-limits.md")).toBeVisible();
      await closeTheTab(page);

      await offer(page, ADDED)
        .getByRole("button", { name: "Add to artifacts" })
        .click();
      await expect(
        page.getByText(`${ADDED} stays where it is`, { exact: true }),
      ).toBeVisible();
      await expect(offers(page)).toBeHidden();
      const first = taskDocumentList(page).getByRole("listitem").first();
      await expect(first).toContainText("rate-limits.md");
      await expect(artifactsTitle(page)).toHaveText("Artifacts1");

      await page.getByRole("button", { name: "Undo" }).click();
      await expect(offer(page, ADDED)).toBeVisible();
      await expect(artifactsTitle(page)).toHaveText("Artifacts0");

      await offer(page, ADDED).getByRole("button", { name: "Dismiss" }).click();
      await expect(offers(page)).toBeHidden();

      await agentToolWrites(page, ADDED);
      await agentToolWrites(page, OTHER);
      await expect(offer(page, OTHER)).toBeVisible();
      await expect(offer(page, ADDED)).toBeHidden();
      await expect(offersTitle(page)).toHaveText(`${OFFERS}1`);
    },
    { env: fakeClaude() },
  );
});

test("an offer is still there after the app starts again", async () => {
  const userData = test.info().outputPath("user-data");
  const testHome = prepareTestHome();
  home = testHome;
  const options = { env: fakeClaude(), home: testHome };
  const work = await withApp(
    userData,
    async (app) => {
      const page = await app.firstWindow();
      await page.setViewportSize(WINDOW);
      const created = await createTask(app, page, "Rate limit");
      await backToClaude(page, created);
      await agentToolWrites(page, OTHER);
      await expect(offer(page, OTHER)).toBeVisible();
      return page.url();
    },
    options,
  );

  await withApp(
    userData,
    async (app) => {
      const page = await reopenApp(app);
      await page.setViewportSize(WINDOW);
      await page.goto(work);
      await expect(offer(page, OTHER)).toContainText("other.md");
      await expect(offersTitle(page)).toHaveText(`${OFFERS}1`);
    },
    options,
  );
});
