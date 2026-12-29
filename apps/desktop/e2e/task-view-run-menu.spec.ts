import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

import {
  type ElectronApplication,
  expect,
  type Locator,
  type Page,
  test,
} from "@playwright/test";

import { git } from "./git-repo.js";
import { sendKeys, shortcut } from "./key-events.js";
import { withApp } from "./launch-app.js";
import {
  addGitRepository,
  openNewTask,
  openTaskView,
  prompt,
  scanBothThemes,
} from "./new-task-screen.js";
import { taskDocumentRow, taskPanel } from "./reader-screen.js";
import {
  commitAll,
  repoWithoutLaunch,
  type ScriptRepo,
} from "./script-tasks.js";

const NOT_CHANGED = "The flow has not changed since this run";
const AGAIN = `Run again with the modified flow…${NOT_CHANGED}`;

const RELEASE_NOTES = `description: Prepare, check, ask, then report
steps:
  - run: ./scripts/prepare.sh
    id: prepare
  - run: ./scripts/check.sh
    id: check
  - ask: Send the report?
    id: send
  - run: ./scripts/report.sh
    id: report
`;

const scratch: ScriptRepo[] = [];

test.afterEach(() => {
  for (const made of scratch.splice(0)) made.remove();
});

function put(root: string, path: string, text: string): void {
  mkdirSync(dirname(join(root, path)), { recursive: true });
  writeFileSync(join(root, path), text, { mode: 0o755 });
}

function repoWithReleaseNotes(): { root: string; gate: string } {
  const platform = repoWithoutLaunch();
  scratch.push(platform);
  const gate = join(dirname(platform.root), "prepare-may-end");
  put(platform.root, ".verdikt/flows/release-notes.yaml", RELEASE_NOTES);
  put(
    platform.root,
    "scripts/prepare.sh",
    `#!/bin/sh\nwhile [ ! -f '${gate}' ]; do sleep 0.1; done\n`,
  );
  put(platform.root, "scripts/check.sh", "#!/bin/sh\necho checked\n");
  put(platform.root, "scripts/report.sh", "#!/bin/sh\necho reported\n");
  commitAll(platform.root, "add the release notes flow");
  git(platform.root, "update-ref", "refs/remotes/origin/main", "HEAD");
  return { root: platform.root, gate };
}

function flowRun(page: Page): Locator {
  return page.getByRole("region", { name: "Flow run", exact: true });
}

function runToggle(page: Page): Locator {
  return flowRun(page).getByRole("button", { name: /\/release-notes/u });
}

function flowActions(page: Page): Locator {
  return flowRun(page).getByRole("button", { name: "Flow actions" });
}

async function expectMenu(
  page: Page,
  entries: readonly string[],
): Promise<void> {
  await flowActions(page).click();
  await expect(page.getByRole("menu").getByRole("menuitem")).toHaveText([
    ...entries,
  ]);
  await expect(runToggle(page)).toHaveAttribute("aria-expanded", "false");
}

function hitsRunToggleWhileDisabled(button: Locator): Promise<boolean> {
  return button.evaluate((node: HTMLButtonElement) => {
    const box = node.getBoundingClientRect();
    node.disabled = true;
    const hit = document.elementFromPoint(
      box.x + box.width / 2,
      box.y + box.height / 2,
    );
    node.disabled = false;
    return hit?.closest("[aria-expanded]") !== null;
  });
}

async function closeMenu(page: Page): Promise<void> {
  await page.keyboard.press("Escape");
  await expect(page.getByRole("menu")).toHaveCount(0);
}

async function pick(page: Page, name: string): Promise<void> {
  await page.getByRole("menuitem", { name, exact: true }).click();
}

async function resize(
  app: ElectronApplication,
  size: { width: number; height: number },
): Promise<void> {
  const shown = await app.firstWindow();
  await app.evaluate(({ BrowserWindow }, { width, height }) => {
    BrowserWindow.getAllWindows()[0]?.setContentSize(width, height);
  }, size);
  await expect
    .poll(() => shown.evaluate(() => window.innerWidth))
    .toBe(size.width);
}

async function shot(shown: Page, name: string): Promise<void> {
  await shown.evaluate(async () => {
    await new Promise((drawn) => {
      requestAnimationFrame(() => requestAnimationFrame(drawn));
    });
    await Promise.allSettled(
      document
        .getAnimations()
        .filter(
          ({ effect }) => effect?.getComputedTiming().endTime !== Infinity,
        )
        .map((animation) => animation.finished),
    );
  });
  await shown.screenshot({ path: test.info().outputPath(`${name}.png`) });
}

async function shotBothThemes(shown: Page, name: string): Promise<void> {
  for (const scheme of ["light", "dark"] as const) {
    await shown.emulateMedia({ colorScheme: scheme });
    await expect(shown.locator("html.dark")).toHaveCount(
      scheme === "dark" ? 1 : 0,
    );
    await shot(shown, `${name}-${scheme}`);
  }
}

async function launch(
  app: ElectronApplication,
  shown: Page,
  root: string,
): Promise<string> {
  await openNewTask(app, shown);
  await addGitRepository(app, shown, root);
  await prompt(shown).fill("/release-notes of the beta");
  await shown.keyboard.press("ControlOrMeta+Enter");
  await shown.getByRole("button", { name: "Trust and start" }).click();
  await expect(shown).toHaveURL(/\/tasks\/[\w-]+\/runs\//u);
  return /\/tasks\/([\w-]+)\//u.exec(shown.url())?.[1] ?? "";
}

test("the menu of the run in the task view offers what the run allows while it works, is paused and waits", async () => {
  const { root, gate } = repoWithReleaseNotes();
  await withApp(test.info().outputPath("user-data"), async (app) => {
    const shown = await app.firstWindow();
    await resize(app, { width: 1280, height: 800 });
    const taskId = await launch(app, shown, root);
    await openTaskView(shown, taskId);
    await expect(flowRun(shown)).toContainText("prepare");

    await expectMenu(shown, ["Pause flow", "Stop flow…"]);
    await shotBothThemes(shown, "running-menu");
    await pick(shown, "Pause flow");
    await expect(flowRun(shown)).toContainText("Pausing");
    writeFileSync(gate, "");
    const resume = flowRun(shown).getByRole("button", { name: "Resume" });
    await expect(resume).toBeVisible();
    expect(await hitsRunToggleWhileDisabled(resume)).toBe(false);
    await expectMenu(shown, [
      "Resume flow",
      "Restart from step…",
      "Stop flow…",
    ]);
    await shotBothThemes(shown, "paused-menu");
    await pick(shown, "Resume flow");
    await expect(shown).toHaveURL(/\/runs\/[\w-]+\/steps\/\d+$/u);
    await expect(shown.getByText("Send the report?").first()).toBeVisible();

    await openTaskView(shown, taskId);
    await expect(
      flowRun(shown).getByRole("link", { name: "Answer" }),
    ).toBeVisible();
    await expectMenu(shown, ["Pause flow", "Restart from step…", "Stop flow…"]);
    await shotBothThemes(shown, "waiting-menu");
  });
});

type Box = NonNullable<Awaited<ReturnType<Locator["boundingBox"]>>>;

type RunRow = { row: Box; age: Box };

async function hoverRun(
  page: Page,
  pointOf: (run: RunRow) => number,
): Promise<void> {
  const row = await runToggle(page).locator("..").boundingBox();
  const age = await flowRun(page)
    .getByText(/^Last activity/u)
    .boundingBox();
  if (row === null || age === null) throw new Error("The run is not on screen");
  await page.mouse.move(pointOf({ row, age }), row.y + row.height / 2);
  await expect
    .poll(() => runToggle(page).evaluate((node) => node.matches(":hover")))
    .toBe(true);
}

test("a run that is done takes the hover and the click over its whole row, and restarts from a step, then stops, from its menu", async () => {
  const { root, gate } = repoWithReleaseNotes();
  writeFileSync(gate, "");
  await withApp(test.info().outputPath("user-data"), async (app) => {
    const shown = await app.firstWindow();
    await resize(app, { width: 1280, height: 800 });
    const taskId = await launch(app, shown, root);
    await shown.getByRole("button", { name: "Continue", exact: true }).click();
    await expect(
      shown.getByRole("region", { name: "Flow", exact: true }),
    ).toContainText("Done");

    await openTaskView(shown, taskId);
    await expect(flowRun(shown)).toContainText("Done");
    const points: ((run: RunRow) => number)[] = [
      ({ row }) => row.x + row.width - 3,
      ({ age }) => age.x + age.width / 2,
      ({ row }) => row.x + row.width / 2,
    ];
    for (const pointOf of points) {
      await hoverRun(shown, pointOf);
      await shown.mouse.down();
      await shown.mouse.up();
      await expect(runToggle(shown)).toHaveAttribute("aria-expanded", "true");
      await hoverRun(shown, pointOf);
      await shown.mouse.down();
      await shown.mouse.up();
      await expect(runToggle(shown)).toHaveAttribute("aria-expanded", "false");
    }
    await hoverRun(shown, ({ row }) => row.x + row.width - 3);
    await shotBothThemes(shown, "row-hovered");

    await expectMenu(shown, ["Restart from step…", AGAIN]);
    await scanBothThemes(shown);
    await shown.getByRole("menuitem", { name: "Restart from step…" }).hover();
    await expect(shown.getByRole("menuitem", { name: /^\d\. / })).toHaveText([
      "1. prepare",
      "2. check",
      "3. send",
      "4. report",
    ]);
    await shotBothThemes(shown, "restart-from-step");
    await pick(shown, "2. check");
    const dialog = shown.getByRole("dialog", {
      name: "Restart /release-notes from check?",
    });
    await expect(dialog).toContainText("Step 1 keeps its results.");
    await shotBothThemes(shown, "restart-dialog");
    await dialog.getByRole("button", { name: "Restart from check" }).click();
    await expect(shown).toHaveURL(/\/runs\/[\w-]+\/steps\/\d+$/u);
    await expect(shown.getByText("Send the report?").first()).toBeVisible();

    await openTaskView(shown, taskId);
    await expect(
      flowRun(shown).getByRole("link", { name: "Answer" }),
    ).toBeVisible();
    await expectMenu(shown, ["Pause flow", "Restart from step…", "Stop flow…"]);
    await pick(shown, "Stop flow…");
    await shown
      .getByRole("dialog", { name: "Stop /release-notes?" })
      .getByRole("button", { name: "Stop flow" })
      .click();
    await expect(flowRun(shown)).toContainText("Canceled");
    await expectMenu(shown, ["Restart from step…", AGAIN]);
    await shotBothThemes(shown, "stopped-menu");
    await closeMenu(shown);
    await resize(app, { width: 800, height: 600 });
    await expectMenu(shown, ["Restart from step…", AGAIN]);
    await shot(shown, "stopped-menu-narrow");
  });
});

test("the task view has the right panel of a step, which ⌥⌘B folds, keeps its state from page to page, and shows while the task is off", async () => {
  const { root, gate } = repoWithReleaseNotes();
  writeFileSync(gate, "");
  await withApp(test.info().outputPath("user-data"), async (app) => {
    const shown = await app.firstWindow();
    await resize(app, { width: 1280, height: 800 });
    const taskId = await launch(app, shown, root);
    await expect(shown.getByText("Send the report?").first()).toBeVisible();
    const onStep = shown.url();
    const header = shown.getByRole("banner");
    const show = header.getByRole("button", { name: "Show right panel" });

    await openTaskView(shown, taskId);
    await expect(taskDocumentRow(shown, "task.md")).toBeVisible();
    await expect(
      taskPanel(shown).getByPlaceholder("Search files by name"),
    ).toBeVisible();
    await scanBothThemes(shown);
    await shotBothThemes(shown, "panel-open");

    await sendKeys(app, shortcut("toggle-right-panel"));
    await expect(show).toBeVisible();
    await expect(taskPanel(shown)).toHaveAttribute("inert");
    await shotBothThemes(shown, "panel-folded");

    await flowRun(shown).getByRole("link", { name: "Answer" }).click();
    await expect(shown).toHaveURL(onStep);
    await expect(show).toBeVisible();
    await openTaskView(shown, taskId);
    await expect(show).toBeVisible();

    await show.click();
    await expect(taskPanel(shown)).not.toHaveAttribute("inert");
    await flowRun(shown).getByRole("link", { name: "Answer" }).click();
    await expect(shown).toHaveURL(onStep);
    await expect(taskDocumentRow(shown, "task.md")).toBeVisible();

    await openTaskView(shown, taskId);
    await shown.getByRole("button", { name: "Turn off" }).click();
    await expect(shown.getByRole("button", { name: "Turn on" })).toBeVisible();
    await expect(taskDocumentRow(shown, "task.md")).toBeVisible();
    await expect(flowActions(shown)).toBeVisible();
    await shotBothThemes(shown, "task-off");
    await sendKeys(app, shortcut("toggle-right-panel"));
    await expect(show).toBeVisible();
    await sendKeys(app, shortcut("toggle-right-panel"));
    await expect(taskPanel(shown)).not.toHaveAttribute("inert");
    await expect(taskDocumentRow(shown, "task.md")).toBeVisible();

    await resize(app, { width: 800, height: 600 });
    await shotBothThemes(shown, "task-off-narrow");
  });
});
