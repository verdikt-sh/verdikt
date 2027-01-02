import { chmodSync, mkdirSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

import {
  type ElectronApplication,
  expect,
  type Locator,
  type Page,
  test,
} from "@playwright/test";
import { expectNoAccessibilityViolations } from "@repo/e2e/accessibility";

import { withApp } from "./launch-app.js";
import {
  addGitRepository,
  openNewTask,
  scanBothThemes,
} from "./new-task-screen.js";
import {
  commitAll,
  homeOf,
  repoWithoutLaunch,
  type ScriptRepo,
} from "./script-tasks.js";
import { resize } from "./shots.js";

const TOOL = "ready-tickets";

const TOOL_SCRIPT = `#!/bin/sh
# Finds the tickets that are ready.
#
# trigger: true
# outputs: [by, url]
cat "$HOME/found.json"
`;

const KEYED_SCRIPT = `#!/bin/sh
# Finds the tickets that are ready.
#
# trigger: true
# secrets: [E2E_TICKETS_KEY]
# outputs: [by]
cat "$HOME/found.json"
`;

const PROJECT_TOOL_SCRIPT = `#!/bin/sh
# Finds the tickets of the repository.
#
# trigger: true
# outputs: [by]
cat "$HOME/of-the-repo.json"
`;

const FLOW = `version: 2
description: Fix a ticket
inputs:
  ticket:
    type: text
    label: Ticket
    required: true
steps:
  - run: ./scripts/collect.sh
    id: collect
  - ask: Is the fix right?
    id: approve
`;

const ME = "u1";

const BURST = 21;

const LOOK_ENDS_MS = 1500;

type Found = { id: string; title: string; by?: string };

const scratch: ScriptRepo[] = [];

test.afterEach(() => {
  for (const made of scratch.splice(0)) made.remove();
});

function put(path: string, text: string): void {
  mkdirSync(dirname(path), { recursive: true });
  const draft = `${path}.draft`;
  writeFileSync(draft, text);
  chmodSync(draft, 0o755);
  renameSync(draft, path);
}

function toolFinds(
  home: string,
  found: readonly Found[],
  file = "found.json",
): void {
  put(
    join(home, file),
    JSON.stringify({
      me: ME,
      events: found.map(({ id, title, by = ME }) => ({
        id,
        title,
        at: new Date().toISOString(),
        by: { id: by, name: by },
        url: `https://tickets.test/${id}`,
      })),
    }),
  );
}

function repoWithFixFlow(): ScriptRepo {
  const platform = repoWithoutLaunch();
  scratch.push(platform);
  put(
    join(platform.root, "scripts", "collect.sh"),
    "#!/bin/sh\necho collected\n",
  );
  put(join(platform.root, ".verdikt", "flows", "fix.yaml"), FLOW);
  commitAll(platform.root, "add the fix flow");
  return platform;
}

function runs(page: Page): Locator {
  return page.getByRole("list", { name: "Runs" }).getByRole("link");
}

async function trust(page: Page, title: RegExp | string): Promise<void> {
  const dialog = page.getByRole("dialog", { name: title });
  await expect(dialog).toBeVisible();
  await expectNoAccessibilityViolations(page, { electron: true });
  await dialog.getByRole("button", { name: /^Trust/u }).click();
}

async function narrow(app: ElectronApplication, page: Page): Promise<void> {
  await resize(app, 360);
  await page.setViewportSize({ width: 360, height: 820 });
}

async function widen(app: ElectronApplication, page: Page): Promise<void> {
  await resize(app, 1280);
  await page.setViewportSize({ width: 1280, height: 820 });
}

async function expectNoSidewaysScroll(main: Locator): Promise<void> {
  const overflow = await main.evaluate(
    (shown) => shown.scrollWidth - shown.clientWidth,
  );
  expect(overflow).toBe(0);
}

test("a tool starts an automation: one run for each event, and it stops to ask when its script changes or too much comes at once", async () => {
  const platform = repoWithFixFlow();
  await withApp(test.info().outputPath("user-data"), async (app) => {
    const page = await app.firstWindow();
    const home = await homeOf(app);
    const script = join(home, ".verdikt", "tools", `${TOOL}.sh`);
    const old = { id: "old", title: "Already there" };
    put(script, TOOL_SCRIPT);
    toolFinds(home, [old]);
    await openNewTask(app, page);
    await addGitRepository(app, page, platform.root);
    await page
      .getByRole("navigation", { name: "Main" })
      .getByRole("link", { name: "Automations" })
      .click();

    await page.getByRole("link", { name: "New automation" }).click();
    await page.getByRole("button", { name: "From a tool" }).click();
    await expect(page.getByRole("combobox", { name: "Tool" })).toHaveText(TOOL);
    await page.getByRole("combobox", { name: "Flow" }).click();
    await page.getByRole("option", { name: /^\/fix/u }).click();
    await expect(page.getByRole("combobox", { name: /^Ticket/u })).toHaveText(
      "Title",
    );
    await scanBothThemes(page);
    await narrow(app, page);
    await expectNoSidewaysScroll(page.getByTestId("main"));
    await widen(app, page);
    await page.getByRole("button", { name: "Create" }).click();
    await trust(page, "Let Verdikt run this tool by itself?");
    await page
      .getByRole("dialog")
      .getByRole("button", { name: /^Trust and save/u })
      .click();

    await page
      .getByTestId("main")
      .getByRole("link", { name: "Fix", exact: true })
      .click();
    const status = page.getByRole("group", { name: "What starts it" });
    const look = status.getByRole("button", { name: "Look now" });
    await expect(status).toContainText("Last look");
    await expect(runs(page)).toHaveCount(0);

    const mine = { id: "t1", title: "Fix the login page" };
    const theirs = { id: "t2", title: "Written by someone else", by: "u2" };
    toolFinds(home, [old, mine, theirs]);
    await look.click();
    await expect(runs(page)).toHaveCount(1);
    await expect(runs(page)).toContainText(mine.title);
    await expect(runs(page)).toContainText("Waits for you");
    await expect(
      page
        .getByRole("complementary", { name: "Sidebar" })
        .getByText(mine.title, { exact: true })
        .first(),
    ).toBeVisible();
    await scanBothThemes(page);

    put(script, `${TOOL_SCRIPT}# changed\n`);
    await look.click();
    const banner = page
      .getByTestId("main")
      .getByRole("status")
      .filter({ hasText: TOOL });
    await expect(banner).toBeVisible();
    await scanBothThemes(page);

    const many = Array.from({ length: BURST }, (_, index) => ({
      id: `many-${String(index)}`,
      title: `Ticket number ${String(index)}`,
    }));
    toolFinds(home, [old, mine, ...many]);
    await banner.getByRole("button").click();
    await trust(page, "Trust this change?");
    await expect(banner).toBeHidden();
    const burst = page
      .getByTestId("main")
      .getByRole("status")
      .filter({ hasText: String(BURST) });
    await burst.getByRole("button").click();
    const dialog = page.getByRole("dialog", {
      name: `${String(BURST)} new events at once`,
    });
    await dialog
      .locator("label")
      .filter({ hasText: /^Ticket number 7\b/u })
      .click();
    await expect(
      dialog.getByRole("checkbox", { name: /^Ticket number 7\b/u }),
    ).toBeChecked();
    await scanBothThemes(page);
    await dialog.getByRole("button", { name: /^Start 1 chosen/u }).click();
    await expect(burst).toBeHidden();
    await expect(runs(page)).toHaveCount(2);
    await expect(runs(page).first()).toContainText("Ticket number 7");

    await narrow(app, page);
    await expectNoSidewaysScroll(
      page.getByRole("main", { name: "Automation" }),
    );
    await runs(page).first().click();
    await expect(page).toHaveURL(/\/tasks\/[0-9a-f-]{36}/u);
    await expect(
      page.getByRole("heading", { level: 1, name: /Ticket number 7/u }),
    ).toBeVisible();
  });
});

test("a trigger that lacks its secret stays stopped after Resume, on its page and in the sidebar", async () => {
  const platform = repoWithFixFlow();
  await withApp(test.info().outputPath("user-data"), async (app) => {
    const page = await app.firstWindow();
    const home = await homeOf(app);
    put(join(home, ".verdikt", "tools", `${TOOL}.sh`), KEYED_SCRIPT);
    toolFinds(home, []);
    await openNewTask(app, page);
    await addGitRepository(app, page, platform.root);
    const main = page.getByRole("navigation", { name: "Main" });
    await main.getByRole("link", { name: "Automations" }).click();
    await page.getByRole("link", { name: "New automation" }).click();
    await page.getByRole("button", { name: "From a tool" }).click();
    await page.getByRole("combobox", { name: "Flow" }).click();
    await page.getByRole("option", { name: /^\/fix/u }).click();
    await expect(
      page.getByRole("list", { name: "Secrets of this tool" }),
    ).toContainText("Missing");
    await page.getByRole("button", { name: "Create" }).click();
    await trust(page, "Let Verdikt run this tool by itself?");
    await page
      .getByRole("dialog")
      .getByRole("button", { name: /^Trust and save/u })
      .click();

    const toLookAt = main.getByRole("link", {
      name: "Automations 1 to look at",
    });
    await expect(toLookAt).toBeVisible();
    await page
      .getByTestId("main")
      .getByRole("link", { name: "Fix", exact: true })
      .click();
    const banner = page
      .getByTestId("main")
      .getByRole("status")
      .filter({ hasText: "Settings › Secrets" });
    await expect(banner).toBeVisible();
    for (let resumed = 0; resumed < 3; resumed += 1) {
      await banner.getByRole("button", { name: "Resume" }).click();
      await page.waitForTimeout(LOOK_ENDS_MS);
      await expect(banner).toBeVisible();
      await expect(toLookAt).toBeVisible();
    }
  });
});

test("a tool of the repository starts an automation, never the personal one of its name, and a commit that changes it stops the trigger", async () => {
  const platform = repoWithFixFlow();
  const inRepo = join(platform.root, ".verdikt", "tools", `${TOOL}.sh`);
  put(inRepo, PROJECT_TOOL_SCRIPT);
  commitAll(platform.root, "add the tool that finds tickets");
  await withApp(test.info().outputPath("user-data"), async (app) => {
    const page = await app.firstWindow();
    const home = await homeOf(app);
    const main = page.getByTestId("main");
    const ofRepo = (found: readonly Found[]): void => {
      toolFinds(home, found, "of-the-repo.json");
    };
    put(join(home, ".verdikt", "tools", `${TOOL}.sh`), TOOL_SCRIPT);
    toolFinds(home, []);
    ofRepo([]);
    await openNewTask(app, page);
    await addGitRepository(app, page, platform.root);
    await page
      .getByRole("navigation", { name: "Main" })
      .getByRole("link", { name: "Automations" })
      .click();
    await page.getByRole("link", { name: "New automation" }).click();
    await page.getByRole("button", { name: "From a tool" }).click();
    await page.getByRole("combobox", { name: "Flow" }).click();
    await page.getByRole("option", { name: /^\/fix/u }).click();
    await page.getByRole("combobox", { name: "Tool" }).click();
    await page.getByRole("option").filter({ hasText: "platform" }).click();
    await expect(main).toContainText("Finds the tickets of the repository.");
    await page.getByRole("button", { name: "Create" }).click();
    await expect(page.getByRole("dialog")).toContainText("of-the-repo.json");
    await trust(page, "Let Verdikt run this tool by itself?");
    await page
      .getByRole("dialog")
      .getByRole("button", { name: /^Trust and save/u })
      .click();

    await main.getByRole("link", { name: "Fix", exact: true }).click();
    const status = page.getByRole("group", { name: "What starts it" });
    const look = status.getByRole("button", { name: "Look now" });
    await expect(status).toContainText("Last look");
    const first = { id: "r1", title: "Found by the repository" };
    toolFinds(home, [{ id: "p1", title: "Found by the personal tool" }]);
    ofRepo([first]);
    await look.click();
    await expect(runs(page)).toHaveCount(1);
    await expect(runs(page)).toContainText(first.title);
    await expect(runs(page)).toContainText("Waits for you");

    put(inRepo, `${PROJECT_TOOL_SCRIPT}# changed\n`);
    commitAll(platform.root, "change the tool that finds tickets");
    ofRepo([first, { id: "r2", title: "Found after the change" }]);
    await look.click();
    const banner = main.getByRole("status").filter({ hasText: TOOL });
    await expect(banner).toBeVisible();
    await expect(runs(page)).toHaveCount(1);
    await banner.getByRole("button", { name: "Review" }).click();
    await trust(page, "Trust this change?");
    await expect(banner).toBeHidden();
    await expect(runs(page)).toHaveCount(2);
    await expect(runs(page).first()).toContainText("Found after the change");
    await expect(main).not.toContainText("Found by the personal tool");
  });
});
