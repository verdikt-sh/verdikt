import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { expect, type Locator, type Page, test } from "@playwright/test";
import { expectNoAccessibilityViolations } from "@repo/e2e/accessibility";
import { TYPING_READY_MESSAGE } from "@repo/sdk/electron-bridge";

import { prepareTestHome } from "../../../scripts/test-env/isolated-env.mts";
import { createGitRepo, git } from "./git-repo.js";
import { type KeyEvent, sendKeys, shortcut } from "./key-events.js";
import { withApp } from "./launch-app.js";
import {
  addGitRepository,
  fakeClaude,
  flowOption,
  openNewTask,
  openTaskView,
  outsideAnyRepo,
  prompt,
  removeScratch,
  submitSession,
} from "./new-task-screen.js";
import { reopenApp } from "./server-screen.js";

const APP_URL = "verdikt-app://app/";
const TASK_ID = "0193f5a0-7c1e-7a00-8000-0000000000a1";
const OTHER_TASK_ID = "0193f5a0-7c1e-7a00-8000-0000000000a2";

test.afterEach(removeScratch);

function labels(page: Page): Locator {
  return page.getByRole("group", { name: "Labels", includeHidden: true });
}

function chip(page: Page, title: string): Locator {
  return labels(page).getByTitle(title, { exact: true });
}

function picker(page: Page): Locator {
  return page.getByRole("dialog", { name: "Labels of the task" });
}

function typed(text: string): KeyEvent[] {
  return [...text].flatMap((keyCode) => [
    { type: "keyDown", keyCode, modifiers: [] },
    { type: "char", keyCode, modifiers: [] },
    { type: "keyUp", keyCode, modifiers: [] },
  ]);
}

async function countTypingReady(page: Page): Promise<void> {
  await page.evaluate((ready) => {
    Reflect.set(window, "__typingReady", 0);
    window.addEventListener("message", ({ data }: MessageEvent<unknown>) => {
      if (
        typeof data === "object" &&
        data !== null &&
        "type" in data &&
        data.type === ready
      ) {
        const count: unknown = Reflect.get(window, "__typingReady");
        Reflect.set(window, "__typingReady", Number(count) + 1);
      }
    });
  }, TYPING_READY_MESSAGE);
}

function typingReadyCount(page: Page): Promise<unknown> {
  return page.evaluate((): unknown => Reflect.get(window, "__typingReady"));
}

test("labels are added, changed and removed from the keyboard, proposed on another task, and still there once the app opens again", async () => {
  const userData = test.info().outputPath("user-data");
  const home = prepareTestHome();
  try {
    await withApp(
      userData,
      async (app) => {
        const page = await app.firstWindow();
        await openTaskView(page, TASK_ID);
        await expect(labels(page)).toHaveText("Add a label");

        await sendKeys(app, shortcut("label-task"));
        await expect(picker(page).getByRole("combobox")).toBeFocused();
        await page.keyboard.type("budget: q1");
        await page.keyboard.press("Enter");
        await expect(picker(page)).toBeHidden();
        await expect(chip(page, "budget=q1")).toBeVisible();

        await labels(page).getByRole("button", { name: "Add a label" }).focus();
        await page.keyboard.press("Enter");
        await expect(picker(page).getByRole("combobox")).toBeFocused();
        await page.keyboard.type("client=acme");
        await page.keyboard.press("Shift+Enter");
        await expect(chip(page, "client=acme")).toBeAttached();
        await page.keyboard.type("urgent");
        await page.keyboard.press("Enter");
        await expect(picker(page)).toBeHidden();
        await expect(
          labels(page).getByRole("button", { name: "Add a label" }),
        ).toBeFocused();

        await chip(page, "client=acme").focus();
        await page.keyboard.press("Enter");
        await page
          .getByRole("menuitem", { name: "Another value…" })
          .press("Enter");
        await expect(picker(page).getByRole("combobox")).toHaveValue("client=");
        await expect(picker(page).getByRole("combobox")).toBeFocused();
        await page.keyboard.type("nova");
        await page.keyboard.press("Enter");
        await expect(chip(page, "client=nova")).toBeFocused();
        await expect(chip(page, "client=acme")).toBeHidden();

        await chip(page, "budget=q1").focus();
        await page.keyboard.press("Enter");
        await page
          .getByRole("menu", { name: "Label budget q1" })
          .getByRole("menuitem", { name: "Remove from this task" })
          .press("Enter");
        await expect(chip(page, "budget=q1")).toBeHidden();
        await expect(chip(page, "client=nova")).toBeFocused();

        for (const scheme of ["light", "dark"] as const) {
          await page.emulateMedia({ colorScheme: scheme });
          await expectNoAccessibilityViolations(page, { electron: true });
        }

        await openTaskView(page, OTHER_TASK_ID);
        await sendKeys(app, shortcut("command-menu"));
        await expect(page.getByRole("combobox")).toBeFocused();
        await page.keyboard.type("label this");
        await page.keyboard.press("Enter");
        await expect(
          picker(page).getByRole("option", { name: /urgent/u }),
        ).toContainText("1 task");
        await expect(picker(page).getByRole("combobox")).toBeFocused();
        await page.keyboard.type("nov");
        await page.keyboard.press("Enter");
        await expect(chip(page, "client=nova")).toBeVisible();
      },
      {
        home,
        seed: [
          { id: TASK_ID, title: "Rate limiting on the public API" },
          { id: OTHER_TASK_ID, title: "Widget dark mode" },
        ],
      },
    );

    await withApp(
      userData,
      async (app) => {
        const page = await reopenApp(app);
        await openTaskView(page, TASK_ID);
        await expect(chip(page, "client=nova")).toBeVisible();
        await expect(chip(page, "urgent")).toBeVisible();
        await expect(chip(page, "budget=q1")).toBeHidden();
      },
      { home },
    );
  } finally {
    rmSync(home.home, { recursive: true, force: true });
  }
});

test("⌘L and a label sent at once put the whole label in the field, and another page closes the picker", async () => {
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await app.firstWindow();
      await openTaskView(page, TASK_ID);
      await expect(labels(page)).toHaveText("Add a label");

      await sendKeys(app, [...shortcut("label-task"), ...typed("urgent")]);
      await expect(picker(page).getByRole("combobox")).toHaveValue("urgent");
      await expect(picker(page).getByRole("combobox")).toBeFocused();

      await openTaskView(page, OTHER_TASK_ID);
      await expect(picker(page)).toBeHidden();

      await page.getByRole("treeitem", { name: /Widget dark mode/u }).focus();
      await sendKeys(app, shortcut("label-task"));
      await expect(picker(page)).toBeVisible();
      await sendKeys(app, shortcut("new-task"));
      await expect(picker(page)).toBeHidden();
      await expect(
        page.getByRole("combobox", { name: "Filter flows" }),
      ).toBeFocused();

      await openTaskView(page, TASK_ID);
      await sendKeys(app, shortcut("label-task"));
      await expect(picker(page)).toBeVisible();
      await openTaskView(page, OTHER_TASK_ID);
      await expect(picker(page)).toBeHidden();
      await expect(labels(page)).toHaveText("Add a label");
    },
    {
      seed: [
        { id: TASK_ID, title: "Rate limiting on the public API" },
        { id: OTHER_TASK_ID, title: "Widget dark mode" },
      ],
    },
  );
});

test("Settings closes the picker for good, and ⌘L there or on the first launch lets the keys go at once", async () => {
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await app.firstWindow();
      await openTaskView(page, TASK_ID);
      await expect(labels(page)).toHaveText("Add a label");
      await sendKeys(app, shortcut("label-task"));
      await expect(picker(page).getByRole("combobox")).toBeFocused();

      await sendKeys(app, shortcut("settings"));
      const search = page.getByRole("searchbox", { name: "Search settings" });
      await expect(search).toBeVisible();
      await expect(picker(page)).toBeHidden();

      await search.focus();
      await countTypingReady(page);
      await sendKeys(app, [...shortcut("label-task"), ...typed("abc")]);
      await expect(search).toHaveValue("abc");
      expect(await typingReadyCount(page)).toBe(1);

      await page.getByRole("link", { name: "Back to app" }).click();
      await expect(labels(page)).toHaveText("Add a label");
      await expect(picker(page)).toBeHidden();

      await sendKeys(app, shortcut("label-task"));
      await expect(picker(page).getByRole("combobox")).toBeFocused();

      await page.goto(`${APP_URL}first-launch`);
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      await countTypingReady(page);
      await sendKeys(app, shortcut("label-task"));
      await expect.poll(() => typingReadyCount(page)).toBe(1);
    },
    { seed: [{ id: TASK_ID, title: "Rate limiting on the public API" }] },
  );
});

test("⌘L pressed while the page loads opens the picker each time", async () => {
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await app.firstWindow();
      await openTaskView(page, TASK_ID);
      for (let load = 0; load < 10; load += 1) {
        await page.reload();
        await expect(
          page.getByRole("button", { name: /^Open in/u }).first(),
        ).toBeVisible();
        await sendKeys(app, shortcut("label-task"));
        await expect(picker(page)).toBeVisible();
        await sendKeys(app, shortcut("label-task"));
        await expect(picker(page)).toBeHidden();
      }
    },
    { seed: [{ id: TASK_ID, title: "Rate limiting on the public API" }] },
  );
});

test("forty labels wrap under the title at 360 px, nothing scrolls sideways, and a click shows the ones left out", async () => {
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await app.firstWindow();
      await openTaskView(page, TASK_ID);
      await expect(labels(page)).toHaveText("Add a label");
      await sendKeys(app, shortcut("label-task"));
      const field = picker(page).getByRole("combobox");
      for (let index = 10; index < 50; index += 1) {
        await field.fill(`ticket-${String(index)}=value ${String(index)}`);
        await field.press("Shift+Enter");
      }
      await field.press("Escape");
      await labels(page).getByRole("button", { name: "+30 more" }).click();
      await expect(chip(page, "ticket-49=value 49")).toBeVisible();

      await page.setViewportSize({ width: 360, height: 720 });
      const fits = await page
        .getByRole("main", { name: "Task" })
        .evaluate((view) => view.scrollWidth <= view.clientWidth);
      expect(fits).toBe(true);
      await expect(chip(page, "ticket-10=value 10")).toBeInViewport();
    },
    { seed: [{ id: TASK_ID, title: "Rate limiting on the public API" }] },
  );
});

test("a label is renamed for every task from its chip, merges with another, and Undo splits them again", async () => {
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await app.firstWindow();
      const addLabel = async (taskId: string, text: string): Promise<void> => {
        await openTaskView(page, taskId);
        await labels(page).getByRole("button", { name: "Add a label" }).click();
        await expect(picker(page).getByRole("combobox")).toBeFocused();
        await page.keyboard.type(text);
        await page.keyboard.press("Enter");
        await expect(picker(page)).toBeHidden();
      };
      const chooseFor = async (title: string, entry: string): Promise<void> => {
        await chip(page, title).click();
        await page.getByRole("menuitem", { name: entry }).click();
      };
      await addLabel(TASK_ID, "client=acme");
      await expect(chip(page, "client=acme")).toBeVisible();
      await addLabel(OTHER_TASK_ID, "client=acme corp");
      await expect(chip(page, "client=acme corp")).toBeVisible();

      await chooseFor("client=acme corp", "Rename acme corp…");
      const rename = page.getByRole("dialog", {
        name: "Rename client=acme corp",
      });
      await expect(rename.getByRole("textbox")).toBeFocused();
      for (const scheme of ["light", "dark"] as const) {
        await page.emulateMedia({ colorScheme: scheme });
        await expectNoAccessibilityViolations(page, { electron: true });
      }
      await page.keyboard.type("acme");
      await expect(rename).toContainText("Merges with client=acme. 1 task.");
      await page.keyboard.press("Enter");
      await expect(rename).toBeHidden();
      await expect(chip(page, "client=acme")).toBeVisible();
      await expect(chip(page, "client=acme")).toBeFocused();

      await page.getByRole("button", { name: "Undo" }).click();
      await expect(chip(page, "client=acme corp")).toBeVisible();
      await openTaskView(page, TASK_ID);
      await expect(chip(page, "client=acme")).toBeVisible();

      await chooseFor("client=acme", "Remove everywhere…");
      await page
        .getByRole("dialog", { name: "Remove client=acme everywhere?" })
        .getByRole("button", { name: /^Remove everywhere/u })
        .click();
      await expect(labels(page)).toHaveText("Add a label");
      await expect(
        labels(page).getByRole("button", { name: "Add a label" }),
      ).toBeFocused();
      await page.getByRole("button", { name: "Undo" }).click();
      await expect(chip(page, "client=acme")).toBeVisible();
    },
    {
      seed: [
        { id: TASK_ID, title: "Rate limiting on the public API" },
        { id: OTHER_TASK_ID, title: "Widget dark mode" },
      ],
    },
  );
});

test("the dialogs of the longest label keep their field and buttons inside, wide or narrow", async () => {
  const longest = `${"k".repeat(40)}=${"W".repeat(80)}`;
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await app.firstWindow();
      const expectInside = async (dialog: Locator): Promise<void> => {
        for (const width of [1280, 380]) {
          await page.setViewportSize({ width, height: 700 });
          await expect
            .poll(() =>
              dialog.evaluate((box) => {
                const edge = box.getBoundingClientRect();
                return [...box.querySelectorAll("h2, input, button")]
                  .map((part) => part.getBoundingClientRect())
                  .every(
                    ({ left, right, top, bottom }) =>
                      left >= edge.left &&
                      right <= edge.right &&
                      top >= 0 &&
                      bottom <= innerHeight,
                  );
              }),
            )
            .toBe(true);
        }
      };
      await openTaskView(page, TASK_ID);
      await labels(page).getByRole("button", { name: "Add a label" }).click();
      await picker(page).getByRole("combobox").fill(longest);
      await page.keyboard.press("Enter");
      await expect(picker(page)).toBeHidden();

      await chip(page, longest).click();
      await page.getByRole("menuitem", { name: /^Rename/u }).click();
      const rename = page.getByRole("dialog", { name: /^Rename/u });
      await expectInside(rename);
      await rename.getByRole("button", { name: "Cancel" }).click();
      await expect(rename).toBeHidden();

      await chip(page, longest).click();
      await page.getByRole("menuitem", { name: "Remove everywhere…" }).click();
      await expectInside(page.getByRole("dialog", { name: /^Remove/u }));
    },
    { seed: [{ id: TASK_ID, title: "Rate limiting on the public API" }] },
  );
});

test("the labels of a new task never cover its prompt, however many and however narrow", async () => {
  const repo = createGitRepo(outsideAnyRepo("platform"));
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await app.firstWindow();
      const field = page.getByRole("combobox", {
        name: "Labels of the new task",
      });
      const overlap = async (): Promise<number> => {
        const text = await prompt(page).boundingBox();
        const below = await labels(page).boundingBox();
        return (text?.y ?? NaN) + (text?.height ?? NaN) - (below?.y ?? NaN);
      };
      await openNewTask(app, page);
      await addGitRepository(app, page, repo);
      await prompt(page).fill("First line\nSecond line\nThird line");
      await page.setViewportSize({ width: 380, height: 700 });
      await expect.poll(overlap).toBeLessThanOrEqual(0);
      await expect(
        labels(page).getByRole("button", { name: "Add a label" }),
      ).toBeInViewport({ ratio: 0.9 });

      await sendKeys(app, shortcut("label-task"));
      for (let index = 10; index < 22; index += 1) {
        await field.fill(`ticket-${String(index)}=value ${String(index)}`);
        await field.press("Shift+Enter");
      }
      await field.press("Escape");
      await expect(chip(page, "ticket-21=value 21")).toBeVisible();

      expect(await overlap()).toBeLessThanOrEqual(0);
      const shown = await prompt(page).evaluate(
        (text) => text.scrollHeight <= text.clientHeight,
      );
      expect(shown).toBe(true);
      await labels(page).getByRole("button", { name: "Add a label" }).focus();
      await expect(
        labels(page).getByRole("button", { name: "Add a label" }),
      ).toBeInViewport();
    },
    { env: fakeClaude() },
  );
});

test("the labels of a flow picked in the list stay under its steps, beside Launch", async () => {
  const repo = createGitRepo(outsideAnyRepo("platform"));
  const flows = join(repo, ".verdikt", "flows");
  const skill = join(repo, ".claude", "skills", "tidy-up");
  mkdirSync(flows, { recursive: true });
  mkdirSync(skill, { recursive: true });
  writeFileSync(join(skill, "SKILL.md"), "Tidy up.\n");
  writeFileSync(
    join(flows, "tidy.yaml"),
    "steps:\n  - skill: tidy-up\n    args: now\n",
  );
  git(repo, "add", "-A");
  git(repo, "commit", "-m", "Add a flow");
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await app.firstWindow();
      const field = page.getByRole("combobox", {
        name: "Labels of the new task",
      });
      await openNewTask(app, page);
      await addGitRepository(app, page, repo);
      await prompt(page).press("Escape");
      await flowOption(page, "/tidy").click();
      await expect(labels(page)).toHaveText("Add a label");
      await sendKeys(app, shortcut("label-task"));
      for (let index = 10; index < 50; index += 1) {
        await field.fill(`ticket-${String(index)}=value ${String(index)}`);
        await field.press("Shift+Enter");
      }
      await field.press("Escape");

      for (const width of [1280, 380]) {
        await page.setViewportSize({ width, height: 820 });
        await expect
          .poll(() =>
            page.getByRole("region", { name: "Preview" }).evaluate((pane) => {
              const [body, footer] = [...pane.children].slice(-2);
              const chips =
                footer?.querySelector("[role=group]")?.parentElement;
              const edge = pane.getBoundingClientRect();
              return (
                body !== undefined &&
                chips !== null &&
                chips !== undefined &&
                body.clientHeight > 0 &&
                chips.getBoundingClientRect().top >=
                  body.getBoundingClientRect().bottom &&
                chips.getBoundingClientRect().bottom <= edge.bottom
              );
            }),
          )
          .toBe(true);
        await expect(
          page.getByRole("button", { name: /^Launch/u }),
        ).toBeInViewport({ ratio: 1 });
      }
    },
    { env: fakeClaude() },
  );
});

test("a task opens with the labels added on New task, which start empty for the next one", async () => {
  const repo = createGitRepo(outsideAnyRepo("platform"));
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await app.firstWindow();
      const draftPicker = page.getByRole("dialog", {
        name: "Labels of the new task",
      });
      await openNewTask(app, page);
      await addGitRepository(app, page, repo);
      await expect(labels(page)).toHaveText("Add a label");

      await prompt(page).focus();
      await sendKeys(app, [...shortcut("label-task"), ...typed("urgent")]);
      await expect(draftPicker.getByRole("combobox")).toHaveValue("urgent");
      await page.keyboard.press("Shift+Enter");
      await page.keyboard.type("client=acme");
      await page.keyboard.press("Enter");
      await expect(draftPicker).toBeHidden();
      await expect(prompt(page)).toBeFocused();
      await expect(chip(page, "client=acme")).toBeVisible();
      for (const scheme of ["light", "dark"] as const) {
        await page.emulateMedia({ colorScheme: scheme });
        await expectNoAccessibilityViolations(page, { electron: true });
      }

      const { taskId } = await submitSession(page, "Fix the login form");
      await openTaskView(page, taskId);
      await expect(chip(page, "client=acme")).toBeVisible();
      await expect(chip(page, "urgent")).toBeVisible();

      await openNewTask(app, page);
      await expect(labels(page)).toHaveText("Add a label");

      await page.reload();
      await openTaskView(page, taskId);
      await expect(chip(page, "client=acme")).toBeVisible();
      await expect(chip(page, "urgent")).toBeVisible();
    },
    { env: fakeClaude() },
  );
});
