import {
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";

import {
  type ElectronApplication,
  expect,
  type Locator,
  type Page,
  test,
} from "@playwright/test";

import { prepareTestHome } from "../../../scripts/test-env/isolated-env.mts";
import { withApp } from "./launch-app.js";
import { addGitRepository, openNewTask, prompt } from "./new-task-screen.js";
import {
  commentComposer,
  commentThread,
  documentHeader,
  foundFiles,
  highlightedPassages,
  openAddFile,
  openFiles,
  reader,
  searchFiles,
  selectionBubble,
  selectPassage,
  tab,
  taskDocumentRow,
  taskPanel,
} from "./reader-screen.js";
import {
  commitAll,
  repoWithoutLaunch,
  type ScriptRepo,
} from "./script-tasks.js";

const FLOW = `description: Try each way from the same start, then keep one
version: 2
steps:
  - run: ./scripts/try.sh
    id: try
    foreach: |
      careful
      terse
      broken
  - choose: \${{ steps.try.outputs }}
    id: pick
    ask: Which version do you keep?
  - run: ./scripts/result.sh
    id: result
`;

const FIRST = {
  careful: "Add a todo, tick it when done.",
  terse: "Todos. Use them.",
};

const LAST = {
  careful: "Add a todo, tick it, then remove it.",
  terse: "Todos. Just use them.",
};

const RESULT = `#!/bin/sh
folder=$(ls -d "$PWD"/.verdikt/tasks/*/ | head -1)
echo "$folder" > "$HOME/task-folder"
echo done >> "$HOME/results"
`;

const LARGE_WINDOW = { width: 1440, height: 900 };

const NARROW_WINDOW = { width: 1040, height: 720 };

type Texts = typeof FIRST;

type Place = { home: string; root: string };

const scratch: ScriptRepo[] = [];
const homes: string[] = [];

test.setTimeout(240_000);

test.afterEach(() => {
  for (const made of scratch.splice(0)) made.remove();
  for (const home of homes.splice(0)) {
    rmSync(home, { recursive: true, force: true });
  }
});

function writeScript({ home }: Place, name: string, body: string): void {
  const scripts = join(home, ".verdikt", "scripts");
  mkdirSync(scripts, { recursive: true });
  writeFileSync(join(scripts, name), body, { mode: 0o755 });
}

function variantsWrite(place: Place, run: number, texts: Texts): void {
  const cases = Object.entries(texts).map(
    ([label, text]) =>
      `  ${label}) printf '# Summary\\n\\n${text}\\n' > "$VERDIKT_ARTIFACTS_DIR/summary.md" ;;`,
  );
  writeScript(
    place,
    "try.sh",
    [
      "#!/bin/sh",
      `# run ${String(run)}`,
      'echo "$VERDIKT_VARIANT" > notes.txt',
      'case "$VERDIKT_VARIANT" in',
      ...cases,
      "  broken) exit 1 ;;",
      "esac",
      "",
    ].join("\n"),
  );
}

function preparePlace(): Place & { env: ReturnType<typeof prepareTestHome> } {
  const platform = repoWithoutLaunch();
  scratch.push(platform);
  writeFileSync(join(platform.root, "notes.txt"), "start\n");
  commitAll(platform.root, "add the notes");
  const env = prepareTestHome();
  homes.push(env.home);
  const place = { env, home: env.home, root: platform.root };
  const flows = join(env.home, ".verdikt", "flows");
  mkdirSync(flows, { recursive: true });
  writeFileSync(join(flows, "ab.yaml"), FLOW);
  writeScript(place, "result.sh", RESULT);
  return place;
}

async function resizeWindow(
  app: ElectronApplication,
  size: { width: number; height: number },
): Promise<void> {
  await app.evaluate(({ BrowserWindow }, { width, height }) => {
    BrowserWindow.getAllWindows()[0]?.setSize(width, height);
  }, size);
  const page = await app.firstWindow();
  await expect
    .poll(() => page.evaluate(() => window.innerWidth))
    .toBe(size.width);
}

async function narrowPanel(page: Page, width: number): Promise<void> {
  const edge = await page
    .getByRole("separator", { name: "Resize right panel" })
    .boundingBox();
  const panel = await taskPanel(page).boundingBox();
  if (edge === null || panel === null) throw new Error("the panel is hidden");
  const at = { x: edge.x + edge.width / 2, y: edge.y + edge.height / 2 };
  await page.mouse.move(at.x, at.y);
  await page.mouse.down();
  await page.mouse.move(at.x + panel.width - width, at.y, { steps: 8 });
  await page.mouse.up();
  await expect
    .poll(async () =>
      Math.round((await taskPanel(page).boundingBox())?.width ?? 0),
    )
    .toBe(width);
}

function choiceCard(page: Page): Locator {
  return page.getByRole("group", { name: "Choose a variant" });
}

function treeRow(page: Page, name: RegExp): Locator {
  return page
    .getByRole("tree", { name: "Tasks" })
    .getByRole("treeitem", { name });
}

function versionMenu(page: Page): Locator {
  return taskPanel(page).getByRole("combobox", { name: "Version" });
}

function documentsOfTask(page: Page): Locator {
  return page
    .getByRole("main", { name: "Task" })
    .getByRole("list", { name: "Documents" })
    .getByRole("listitem")
    .filter({ hasText: "summary.md" });
}

async function shot(page: Page, name: string): Promise<void> {
  await page.screenshot({
    path: test.info().outputPath(`${name}.png`),
    animations: "disabled",
  });
}

async function shotInBothThemes(page: Page, name: string): Promise<void> {
  for (const scheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    await shot(page, `${name}-${scheme}`);
  }
}

async function versions(page: Page, name: string): Promise<string[]> {
  await versionMenu(page).click();
  const options = page.getByRole("option");
  await expect(options.first()).toBeVisible();
  const told = await options.allTextContents();
  await shotInBothThemes(page, name);
  await page.keyboard.press("Escape");
  await expect(options).toHaveCount(0);
  return told;
}

async function showVersion(page: Page, label: string): Promise<void> {
  await versionMenu(page).click();
  await page.getByRole("option", { name: label }).click();
  await expect(versionMenu(page)).toHaveText(label);
}

async function openTaskPage(page: Page): Promise<void> {
  await treeRow(page, /^\/ab(,|$)/u)
    .getByRole("link")
    .first()
    .click();
  await expect(documentsOfTask(page).first()).toBeVisible();
}

async function openChoice(page: Page): Promise<void> {
  await treeRow(page, /^pick/u).getByRole("link").click();
  await expect(taskPanel(page)).toBeVisible();
}

async function oneRowEverywhere(
  page: Page,
  { mark, name }: { mark: RegExp; name: string },
): Promise<void> {
  const row = taskDocumentRow(page, "summary.md");
  await expect(row).toHaveCount(1);
  await expect(row).toHaveText(mark);
  await shotInBothThemes(page, `${name}-rows`);

  await searchFiles(taskPanel(page)).fill("summary");
  const found = foundFiles(taskPanel(page)).getByRole("option");
  await expect(found).toHaveCount(1);
  await expect(found).toHaveText(mark);
  await shot(page, `${name}-search`);
  await searchFiles(taskPanel(page)).fill("");

  await openTaskPage(page);
  await expect(documentsOfTask(page)).toHaveCount(1);
  await expect(documentsOfTask(page)).toContainText(mark);
  await shotInBothThemes(page, `${name}-task-page`);
  await page.goBack();

  await row.getByRole("link").click();
  await expect(reader(page, "summary.md")).toBeVisible();
  const popover = await openAddFile(page);
  const listed = popover
    .getByRole("list", { name: "Artifacts" })
    .getByRole("listitem")
    .filter({ hasText: "summary.md" });
  await expect(listed).toHaveCount(1);
  await expect(listed).toHaveText(mark);
  await shot(page, `${name}-add-menu`);
  await page.keyboard.press("Escape");
  await expect(popover).toBeHidden();
}

function resultsOf({ home }: Place): number {
  const file = join(home, "results");
  return existsSync(file)
    ? readFileSync(file, "utf8").trim().split("\n").length
    : 0;
}

function taskFile({ home }: Place, name: string): string {
  return join(readFileSync(join(home, "task-folder"), "utf8").trim(), name);
}

async function keep(
  page: Page,
  place: Place,
  { label, run }: { label: keyof Texts; run: number },
): Promise<void> {
  await choiceCard(page).getByRole("radio", { name: label }).check();
  await choiceCard(page)
    .getByRole("button", { name: `Keep ${label}` })
    .click();
  await expect.poll(() => resultsOf(place)).toBe(run);
}

async function closeTheDocument(page: Page): Promise<void> {
  await tab(page, "summary.md").hover();
  await taskPanel(page)
    .getByRole("button", { name: "Close summary.md", includeHidden: true })
    .click();
  await expect(openFiles(page)).toHaveCount(0);
}

async function runAgain(page: Page, run: number): Promise<void> {
  await closeTheDocument(page);
  await treeRow(page, /^Flow \/ab .*done/u)
    .last()
    .click({ button: "right" });
  await page.getByRole("menuitem", { name: /^Run again/u }).click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: `Start run ${String(run)}` })
    .click();
  await expect(choiceCard(page)).toBeVisible({ timeout: 45_000 });
}

async function expectCommentOn(page: Page, passage: string): Promise<void> {
  await expect
    .poll(async () => (await highlightedPassages(page)).map(({ text }) => text))
    .toEqual([passage]);
}

async function commentOn(page: Page, text: string): Promise<void> {
  await selectPassage(page, {
    scope: reader(page, "summary.md").getByText(text),
    from: "Todos",
    to: "them",
  });
  await selectionBubble(page).click();
  await expect(commentComposer(page).getByRole("textbox")).toBeFocused();
  await page.keyboard.type("Say what for.");
  await page.keyboard.press("ControlOrMeta+Enter");
  await expect(commentThread(page, "Todos. Use them")).toBeVisible();
}

test("a document has one row over its variants and runs, a menu of its versions, comments that stay with their text, and versions deleted one at a time", async () => {
  const place = preparePlace();
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await app.firstWindow();
      await resizeWindow(app, LARGE_WINDOW);
      await openNewTask(app, page);
      await addGitRepository(app, page, place.root);
      variantsWrite(place, 1, FIRST);
      await prompt(page).fill("/ab");
      await page.keyboard.press("ControlOrMeta+Enter");
      await openChoice(page);

      await test.step("before the choice, the row counts the variants", async () => {
        await oneRowEverywhere(page, {
          mark: /summary\.md2/u,
          name: "before-the-choice",
        });
        await expect(openFiles(page).getByRole("tab")).toHaveText([
          "summary.md",
        ]);
        await expect(reader(page, "summary.md")).toContainText(FIRST.careful);
        await expect(
          taskPanel(page).getByRole("button", { name: "More actions" }),
        ).toHaveCount(0);
        expect(await versions(page, "before-the-choice-menu")).toEqual([
          "Run 1 · careful ",
          "Run 1 · terse ",
        ]);
        await showVersion(page, "Run 1 · terse");
        await expect(openFiles(page).getByRole("tab")).toHaveText([
          "summary.md",
        ]);
        await commentOn(page, FIRST.terse);
      });

      await test.step("after it, the row names the version in the worktree, and the comment followed it", async () => {
        await keep(page, place, { label: "terse", run: 1 });
        await oneRowEverywhere(page, {
          mark: /summary\.md2/u,
          name: "one-run",
        });
        await expect(reader(page, "summary.md")).toContainText(FIRST.terse);
        await expectCommentOn(page, "Todos. Use them");
        expect(await versions(page, "one-run-menu")).toEqual([
          "Run 1 · terse in the worktree · kept · 1 comment",
          "Run 1 · careful not kept",
        ]);
      });

      await test.step("a second run with the same content is told with the first, except the version with a comment", async () => {
        variantsWrite(place, 2, FIRST);
        await runAgain(page, 2);
        await keep(page, place, { label: "careful", run: 2 });
        await oneRowEverywhere(page, {
          mark: /summary\.md3/u,
          name: "same-content",
        });
        expect(await versions(page, "same-content-menu")).toEqual([
          "Runs 1 and 2 · careful in the worktree · kept",
          "Run 2 · terse not kept",
          "Run 1 · terse kept · 1 comment",
        ]);
        await showVersion(page, "Run 1 · terse");
        await expectCommentOn(page, "Todos. Use them");
      });

      await test.step("a third run with another content adds its versions", async () => {
        variantsWrite(place, 3, LAST);
        await runAgain(page, 3);
        await keep(page, place, { label: "terse", run: 3 });
        await oneRowEverywhere(page, {
          mark: /summary\.md5/u,
          name: "three-runs",
        });
        expect(await versions(page, "three-runs-menu")).toEqual([
          "Run 3 · terse in the worktree · kept",
          "Run 3 · careful not kept",
          "Runs 1 and 2 · careful kept",
          "Run 2 · terse not kept",
          "Run 1 · terse kept · 1 comment",
        ]);
        await resizeWindow(app, NARROW_WINDOW);
        await shotInBothThemes(page, "narrow");
        await versions(page, "narrow-menu");
        await narrowPanel(page, 440);
        await expect(
          documentHeader(page).getByText("summary.md", { exact: true }).first(),
        ).toBeVisible();
        await expect(reader(page, "summary.md")).toBeVisible();
        await versions(page, "narrow-panel-menu");
        await resizeWindow(app, LARGE_WINDOW);
      });

      await test.step("deleting erases the version on screen alone", async () => {
        const careful = taskFile(place, "variants/careful@r3/summary.md");
        expect(readFileSync(careful, "utf8")).toContain(LAST.careful);
        await showVersion(page, "Run 3 · careful");
        await expect(reader(page, "summary.md")).toContainText(LAST.careful);
        await taskPanel(page)
          .getByRole("button", { name: "More actions" })
          .click();
        await page.getByRole("menuitem", { name: "Delete" }).click();
        const dialog = page.getByRole("dialog", { name: "Delete summary.md?" });
        await expect(dialog).toContainText(
          "Only the version Run 3 · careful is deleted. The other 4 versions stay.",
        );
        await shotInBothThemes(page, "delete");
        await dialog.getByRole("button", { name: /^Delete/u }).click();

        await expect(versionMenu(page)).toHaveText("Run 3 · terse");
        await expect(reader(page, "summary.md")).toContainText(LAST.terse);
        expect(await versions(page, "after-the-deletion-menu")).toEqual([
          "Run 3 · terse in the worktree · kept",
          "Runs 1 and 2 · careful kept",
          "Run 2 · terse not kept",
          "Run 1 · terse kept · 1 comment",
        ]);
        expect(existsSync(careful)).toBe(false);
        expect(readFileSync(taskFile(place, "summary.md"), "utf8")).toContain(
          LAST.terse,
        );
        await closeTheDocument(page);
        await oneRowEverywhere(page, {
          mark: /summary\.md4/u,
          name: "after-the-deletion",
        });
      });
    },
    { home: place.env },
  );
});
