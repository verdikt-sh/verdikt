import { realpathSync } from "node:fs";

import {
  type ElectronApplication,
  expect,
  type Locator,
  type Page,
  test,
} from "@playwright/test";
import { expectNoAccessibilityViolations } from "@repo/e2e/accessibility";

import { cleanCreatedTasks, createTask } from "./created-task.js";
import {
  FILE_MANAGER,
  installArgumentProbe,
  installFakeOpen,
  terminalPathOf,
} from "./fake-open.js";
import { sendKeys, shortcut } from "./key-events.js";
import { withApp } from "./launch-app.js";
import { mockupTasks } from "./mockup-tasks.js";
import { fakeClaude, heading } from "./new-task-screen.js";

const APP_URL = "verdikt-app://app/";
const EDITOR_URL = `${APP_URL}settings/open-in`;
const PINNED_FIRST_VIEW = `${APP_URL}tasks/00000000-0000-4000-8000-000000000000`;

test.afterEach(() => {
  cleanCreatedTasks();
});

async function openOpenInSettings(app: ElectronApplication): Promise<Page> {
  const page = await app.firstWindow();
  await expect(heading(page)).toBeVisible();
  await expect(async () => {
    await sendKeys(app, shortcut("settings"));
    await expect(page).toHaveURL(/settings\//, { timeout: 1000 });
  }).toPass();
  await page
    .getByRole("navigation", { name: "Settings" })
    .getByRole("link", { name: "Open in" })
    .click();
  await expect(page).toHaveURL(EDITOR_URL);
  await expect(openInList(page).getByRole("listitem").first()).toBeVisible();
  return page;
}

function openInList(page: Page): Locator {
  return page.getByRole("list", { name: "Open in" });
}

function row(page: Page, name: string): Locator {
  return openInList(page)
    .getByRole("listitem")
    .filter({
      has: page.getByRole("button", { name: `Move ${name}`, exact: true }),
    });
}

function names(page: Page): Promise<string[]> {
  return openInList(page)
    .getByRole("button", { name: /^Move / })
    .evaluateAll((handles) =>
      handles.map((handle) =>
        (handle.getAttribute("aria-label") ?? "").replace(/^Move /, ""),
      ),
    );
}

function besideOf(order: string[], name: string): string {
  const at = order.indexOf(name);
  const beside = order[at + 1] ?? order[at - 1];
  if (beside === undefined) throw new Error(`nothing beside ${name}`);
  return beside;
}

function keysOf(target: Locator): Promise<string[]> {
  return target.locator('kbd[data-slot="kbd"]').allTextContents();
}

async function addCommand(
  page: Page,
  command: { name: string; line: string },
): Promise<void> {
  await page.getByRole("button", { name: "Add a custom command" }).click();
  await page.getByLabel("Name", { exact: true }).fill(command.name);
  await page.getByLabel("Command", { exact: true }).fill(command.line);
  await page.getByLabel("Command", { exact: true }).press("Enter");
  await expect(row(page, command.name)).toBeVisible();
}

async function dragFirst(page: Page, name: string): Promise<void> {
  const handle = row(page, name).getByRole("button", {
    name: `Move ${name}`,
    exact: true,
  });
  const first = openInList(page).getByRole("listitem").first();
  const from = await handle.boundingBox();
  const to = await first.boundingBox();
  if (from === null || to === null)
    throw new Error("the rows are not laid out");
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(from.x + from.width / 2, to.y + 4, { steps: 8 });
  await expect(
    page.locator('[data-reorder-row][data-dragging="true"]'),
  ).toHaveCount(1);
  await page.mouse.up();
}

async function moveFirstWithKeys(page: Page, name: string): Promise<void> {
  const handle = row(page, name).getByRole("button", {
    name: `Move ${name}`,
    exact: true,
  });
  await handle.focus();
  const position = (await names(page)).indexOf(name);
  for (let step = 0; step < position; step += 1) {
    await page.keyboard.press("ArrowUp");
  }
  await expect.poll(() => names(page).then((list) => list[0])).toBe(name);
}

test("a custom command added, renamed, dragged first then removed keeps that order across relaunches", async () => {
  const userData = test.info().outputPath("user-data");
  let rest: string[] = [];

  await withApp(userData, async (app) => {
    const page = await openOpenInSettings(app);
    await addCommand(page, { name: "Lazygit", line: "lazygit -p {path}" });
    await addCommand(page, { name: "tmux window", line: "tmux -c {path}" });

    await row(page, "Lazygit")
      .getByRole("button", { name: "Edit Lazygit" })
      .click();
    await page.getByLabel("Name", { exact: true }).fill("Lazygit tab");
    await page.getByRole("button", { name: "Save" }).click();
    await expect(row(page, "Lazygit tab")).toBeVisible();
    await expect(
      row(page, "Lazygit tab").getByRole("button", {
        name: "Edit Lazygit tab",
      }),
    ).toBeFocused();

    await dragFirst(page, "Lazygit tab");
    await expect
      .poll(() => names(page).then((list) => list[0]))
      .toBe("Lazygit tab");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Open in");
  });

  await withApp(userData, async (app) => {
    const page = await openOpenInSettings(app);

    const order = await names(page);
    expect(order[0]).toBe("Lazygit tab");
    expect(order).toContain("tmux window");
    await expect(row(page, "Lazygit tab")).toContainText("lazygit -p {path}");
    expect(await keysOf(row(page, "Lazygit tab"))).toEqual(
      process.platform === "darwin" ? ["⌘", "O"] : ["Ctrl", "Shift", "O"],
    );
    await expect(row(page, "Lazygit tab")).toContainText("Default editor");

    const neighbour = besideOf(await names(page), "tmux window");
    await row(page, "tmux window")
      .getByRole("button", { name: "Remove tmux window" })
      .click();
    await expect(row(page, "tmux window")).toHaveCount(0);
    await expect(
      row(page, neighbour).getByRole("button", {
        name: `Move ${neighbour}`,
        exact: true,
      }),
    ).toBeFocused();
    rest = await names(page);
  });

  await withApp(userData, async (app) => {
    const page = await openOpenInSettings(app);

    await expect.poll(() => names(page)).toEqual(rest);
    expect(rest).not.toContain("tmux window");
  });
});

test("one custom command added, renamed, dragged first then removed leaves the rest in its order after a relaunch", async () => {
  const userData = test.info().outputPath("user-data");
  let rest: string[] = [];

  await withApp(userData, async (app) => {
    const page = await openOpenInSettings(app);
    await addCommand(page, { name: "Lazygit", line: "lazygit -p {path}" });
    await row(page, "Lazygit")
      .getByRole("button", { name: "Edit Lazygit" })
      .click();
    await page.getByLabel("Name", { exact: true }).fill("Lazygit tab");
    await page.getByRole("button", { name: "Save" }).click();
    await expect(row(page, "Lazygit tab")).toBeVisible();
    const before = (await names(page)).filter((name) => name !== "Lazygit tab");

    await dragFirst(page, "Lazygit tab");
    await expect.poll(() => names(page)).toEqual(["Lazygit tab", ...before]);
    await row(page, "Lazygit tab")
      .getByRole("button", { name: "Remove Lazygit tab" })
      .click();

    await expect(row(page, "Lazygit tab")).toHaveCount(0);
    rest = await names(page);
    expect(rest).toEqual(before);
  });

  await withApp(userData, async (app) => {
    const page = await openOpenInSettings(app);

    await expect.poll(() => names(page)).toEqual(rest);
  });
});

test("Undo in the toast puts a removed custom command back at its place, and it stays there after a relaunch", async () => {
  const userData = test.info().outputPath("user-data");
  let before: string[] = [];

  await withApp(userData, async (app) => {
    const page = await openOpenInSettings(app);
    await addCommand(page, { name: "Lazygit", line: "lazygit -p {path}" });
    await addCommand(page, { name: "tmux window", line: "tmux -c {path}" });
    await moveFirstWithKeys(page, "Lazygit");
    before = await names(page);

    await row(page, "Lazygit")
      .getByRole("button", { name: "Remove Lazygit" })
      .click();
    await expect(row(page, "Lazygit")).toHaveCount(0);
    const notice = page
      .getByRole("region", { name: /Notifications/ })
      .getByRole("listitem")
      .filter({ hasText: "Custom command removed" })
      .filter({ hasText: "Lazygit" });
    await notice.getByRole("button", { name: "Undo" }).click();

    await expect.poll(() => names(page)).toEqual(before);
    await expect(
      row(page, "Lazygit").getByRole("button", {
        name: "Move Lazygit",
        exact: true,
      }),
    ).toBeFocused();
    await expect(row(page, "Lazygit")).toContainText("Default editor");
  });

  await withApp(userData, async (app) => {
    const page = await openOpenInSettings(app);

    await expect.poll(() => names(page)).toEqual(before);
  });
});

test("the arrow keys move a row from its handle, and the focus follows it", async () => {
  await withApp(test.info().outputPath("user-data"), async (app) => {
    const page = await openOpenInSettings(app);
    await addCommand(page, { name: "Lazygit", line: "lazygit -p {path}" });
    const before = await names(page);
    const handle = row(page, "Lazygit").getByRole("button", {
      name: "Move Lazygit",
      exact: true,
    });

    await handle.focus();
    await page.keyboard.press("ArrowUp");

    await expect
      .poll(() => names(page))
      .toEqual([...before.slice(0, -2), "Lazygit", ...before.slice(-2, -1)]);
    await expect(handle).toBeFocused();
    await page.keyboard.press("ArrowDown");
    await expect.poll(() => names(page)).toEqual(before);
    await expect(handle).toBeFocused();
  });
});

test("hiding Finder greys it out and takes ⇧ ⌘ O from it, across a relaunch", async () => {
  const userData = test.info().outputPath("user-data");

  await withApp(userData, async (app) => {
    const page = await openOpenInSettings(app);
    await addCommand(page, { name: "Lazygit", line: "lazygit -p {path}" });
    await moveFirstWithKeys(page, "Lazygit");
    expect(await keysOf(row(page, FILE_MANAGER))).toEqual(
      process.platform === "darwin" ? ["⇧", "⌘", "O"] : ["Ctrl", "Alt", "O"],
    );

    const eye = row(page, FILE_MANAGER).getByRole("button", {
      name: `Show ${FILE_MANAGER} in the menu`,
    });
    await eye.click();

    await expect(eye).toHaveAttribute("aria-pressed", "false");
    await expect(row(page, FILE_MANAGER)).toContainText(/not in the menu/i);
    await expect.poll(() => keysOf(row(page, FILE_MANAGER))).toEqual([]);
  });

  await withApp(userData, async (app) => {
    const page = await openOpenInSettings(app);

    await expect(row(page, FILE_MANAGER)).toContainText(/not in the menu/i);
    expect(await keysOf(row(page, FILE_MANAGER))).toEqual([]);
  });
});

test("Add stays inactive while a field is empty, and Escape closes the form without leaving Settings", async () => {
  await withApp(test.info().outputPath("user-data"), async (app) => {
    const page = await openOpenInSettings(app);
    const before = await names(page);
    await page.getByRole("button", { name: "Add a custom command" }).click();
    await expect(page.getByLabel("Name", { exact: true })).toBeFocused();
    const add = page.getByRole("button", {
      name: /^Add(?! a custom command)/u,
    });

    await expect(add).toHaveAttribute("aria-disabled", "true");
    await page.getByLabel("Name", { exact: true }).fill("Lazygit");
    await page.getByLabel("Name", { exact: true }).press("Enter");
    await expect(page.getByLabel("Name", { exact: true })).toBeVisible();
    await expect(add).toHaveAttribute("aria-disabled", "true");

    await page.getByLabel("Name", { exact: true }).press("Escape");

    await expect(page.getByLabel("Name", { exact: true })).toHaveCount(0);
    await expect(page).toHaveURL(EDITOR_URL);
    await expect(
      page.getByRole("button", { name: "Add a custom command" }),
    ).toBeFocused();
    expect(await names(page)).toEqual(before);
  });
});

test("Escape during a drag puts the order back and stays in Settings", async () => {
  await withApp(test.info().outputPath("user-data"), async (app) => {
    const page = await openOpenInSettings(app);
    await addCommand(page, { name: "Lazygit", line: "lazygit -p {path}" });
    const before = await names(page);
    const handle = row(page, "Lazygit").getByRole("button", {
      name: "Move Lazygit",
      exact: true,
    });
    const from = await handle.boundingBox();
    const to = await openInList(page)
      .getByRole("listitem")
      .first()
      .boundingBox();
    if (from === null || to === null)
      throw new Error("the rows are not laid out");

    await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
    await page.mouse.down();
    await page.mouse.move(from.x + from.width / 2, to.y + 4, { steps: 8 });
    await expect
      .poll(() => names(page).then((list) => list[0]))
      .toBe("Lazygit");
    await page.keyboard.press("Escape");
    await page.mouse.up();

    await expect.poll(() => names(page)).toEqual(before);
    await expect(page).toHaveURL(EDITOR_URL);
  });
});

test("a long name leaves the buttons of its row in reach at 360 px", async () => {
  const name = "A custom command whose name goes on and on";
  await withApp(test.info().outputPath("user-data"), async (app) => {
    const page = await openOpenInSettings(app);
    await addCommand(page, { name, line: "tmux new-window -c {path}" });
    await page.setViewportSize({ width: 360, height: 720 });

    const remove = row(page, name).getByRole("button", {
      name: `Remove ${name}`,
    });
    await remove.scrollIntoViewIfNeeded();
    await expect(remove).toBeInViewport({ ratio: 1 });
    expect(
      await page
        .getByRole("region", { name: "Settings" })
        .evaluate((main) => main.scrollWidth - main.clientWidth),
    ).toBeLessThanOrEqual(0);
  });
});

for (const theme of ["light", "dark"] as const) {
  test(`the Open in list and its form meet WCAG 2.2 AA in the ${theme} theme`, async () => {
    await withApp(test.info().outputPath("user-data"), async (app) => {
      const page = await openOpenInSettings(app);
      await page.emulateMedia({ colorScheme: theme });
      await expect(page.locator("html")).toHaveClass(
        theme === "dark" ? /dark/ : /^(?!.*dark)/,
      );
      await addCommand(page, { name: "Lazygit", line: "lazygit -p {path}" });
      await expectNoAccessibilityViolations(page, { electron: true });

      await row(page, "Lazygit")
        .getByRole("button", { name: "Edit Lazygit" })
        .click();
      await expect(page.getByLabel("Name", { exact: true })).toBeFocused();
      await expectNoAccessibilityViolations(page, { electron: true });
    });
  });
}

function headerOpenIn(page: Page): Locator {
  return page.getByRole("banner").getByRole("button", { name: "Open in" });
}

async function openHeaderMenu(page: Page): Promise<Locator> {
  await headerOpenIn(page).click();
  const menu = page.getByRole("menu");
  await expect(menu).toBeVisible();
  return menu;
}

async function chooseInHeader(page: Page, name: string): Promise<void> {
  const menu = await openHeaderMenu(page);
  await menu
    .getByRole("menuitem", { name: new RegExp(`^${name}`, "u") })
    .click();
}

function toast(page: Page, text: string): Locator {
  return page.locator("[data-sonner-toast]").filter({ hasText: text });
}

async function openTaskView(page: Page, taskId: string): Promise<void> {
  await page.goto(`${APP_URL}tasks/${taskId}`);
  await expect(headerOpenIn(page)).toBeVisible();
}

function realpathOf(path: string | undefined): string {
  return path === undefined ? "" : realpathSync(path);
}

test("the header's Open in menu follows Settings, opens the task's worktree in an app or Finder, and says when it cannot", async () => {
  const fake = installFakeOpen(test.info().outputPath("fake-open"));
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await app.firstWindow();
      const { taskId, worktree } = await createTask(app, page, "Open me");
      await openTaskView(page, taskId);

      const menu = await openHeaderMenu(page);
      const items = menu.getByRole("menuitem");
      await expect(items.last()).toHaveText("Edit this list…");
      await expect(items.first()).toContainText(
        process.platform === "darwin" ? "⌘O" : "Ctrl+Shift+O",
      );
      const shown = (await items.allTextContents())
        .slice(0, -1)
        .map((text) => text.replace(/([⇧⌘]+|Ctrl\+(Shift|Alt)\+)O$/u, ""));
      expect(shown).toEqual(expect.arrayContaining([FILE_MANAGER, "Terminal"]));
      await page.keyboard.press("Escape");

      await chooseInHeader(page, "Terminal");
      await expect.poll(() => fake.calls().length).toBe(1);
      const [terminal] = fake.calls();
      expect(realpathOf(terminalPathOf(terminal))).toBe(realpathSync(worktree));

      await chooseInHeader(page, FILE_MANAGER);
      await expect.poll(() => fake.calls().length).toBe(2);
      const finder = fake.calls()[1] ?? [];
      expect(finder).toHaveLength(1);
      expect(realpathOf(finder[0])).toBe(realpathSync(worktree));

      fake.failNext();
      await chooseInHeader(page, "Terminal");
      await expect(toast(page, "Could not open in Terminal")).toContainText(
        "It was not found on this device.",
      );

      const listed = await openHeaderMenu(page);
      await listed.getByRole("menuitem", { name: "Edit this list…" }).click();
      await expect(page).toHaveURL(EDITOR_URL);
      await expect(
        openInList(page).getByRole("listitem").first(),
      ).toBeVisible();
      expect(await names(page)).toEqual(shown);
    },
    { env: { ...fakeClaude(), ...fake.env } },
  );
});

test("a custom command of the header's menu runs in the user's shell with the worktree as one argument, and its failures say so", async () => {
  const fake = installFakeOpen(test.info().outputPath("fake-open"));
  const probe = installArgumentProbe(test.info().outputPath("probe"));
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await app.firstWindow();
      const { taskId, worktree } = await createTask(app, page, "Open me");
      await openTaskView(page, taskId);
      const menu = await openHeaderMenu(page);
      await menu.getByRole("menuitem", { name: "Edit this list…" }).click();
      await expect(page).toHaveURL(EDITOR_URL);
      await addCommand(page, {
        name: "Probe",
        line: `/bin/sh '${probe.script}' --folder={path} && /usr/bin/true`,
      });
      await addCommand(page, {
        name: "Nowhere",
        line: "verdikt-no-such-program {path}",
      });
      await addCommand(page, { name: "Broken", line: "exit 3" });
      await openTaskView(page, taskId);

      await chooseInHeader(page, "Probe");
      await expect.poll(() => probe.received()).not.toBeNull();
      const received = probe.received() ?? [];
      expect(received).toHaveLength(1);
      expect(realpathOf(received[0]?.replace(/^--folder=/u, ""))).toBe(
        realpathSync(worktree),
      );

      await chooseInHeader(page, "Nowhere");
      await expect(toast(page, "Could not open in Nowhere")).toBeVisible();

      await chooseInHeader(page, "Broken");
      await expect(toast(page, "Broken stopped with an error")).toContainText(
        "Check its command in Settings › Open in.",
      );
      expect(fake.calls()).toEqual([]);
    },
    { env: { ...fakeClaude(), ...fake.env } },
  );
});

test("the header's Open in menu says the worktree is not ready for a task whose worktree failed", async () => {
  const fake = installFakeOpen(test.info().outputPath("fake-open"));
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await app.firstWindow();
      await expect(page).toHaveURL(PINNED_FIRST_VIEW);

      await chooseInHeader(page, FILE_MANAGER);

      await expect(
        toast(page, "The worktree of this task is not ready yet."),
      ).toBeVisible();
      expect(fake.calls()).toEqual([]);
    },
    {
      env: fake.env,
      seed: mockupTasks(60).map((task, index) =>
        index === 0 ? { ...task, worktree: "failed" as const } : task,
      ),
    },
  );
});
