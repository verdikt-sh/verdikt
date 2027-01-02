import { randomUUID } from "node:crypto";
import { rmSync } from "node:fs";

import {
  type ElectronApplication,
  expect,
  type Locator,
  type Page,
  test,
} from "@playwright/test";
import { expectNoAccessibilityViolations } from "@repo/e2e/accessibility";

import { prepareTestHome } from "../../../scripts/test-env/isolated-env.mts";
import { type TestHome, withApp } from "./launch-app.js";
import { seedTasks } from "./seed-tasks.js";
import { connectedApp, reopenApp, EMAIL } from "./server-screen.js";
import { type StoredTaskInput, storeTaskFiles } from "./stored-files.js";
import {
  NORTHWIND,
  scriptedIdentity,
  TestServer,
  type TestServerScript,
} from "./test-server.js";

const STORAGE_URL = "verdikt-app://app/settings/storage";

const MEGABYTE = 1_000_000;

const NARROW = { width: 360, height: 780 };

const IN_NORTHWIND: StoredTaskInput = {
  id: randomUUID(),
  title: "Add rate limiting",
  ignored: { "node_modules/left-pad/index.js": 3 * MEGABYTE },
};

const IN_PERSONAL: StoredTaskInput = {
  id: randomUUID(),
  title: "Dotfiles cleanup",
  repoName: "dotfiles",
  ignored: { "node_modules/tokens/index.js": 5 * MEGABYTE },
};

const homes: string[] = [];

test.afterEach(() => {
  for (const home of homes.splice(0)) {
    rmSync(home, { recursive: true, force: true });
  }
});

type Run = {
  userData: string;
  home: TestHome;
  server: TestServer;
};

function northwindWith(sending: TestServerScript["sending"]): TestServerScript {
  return { ...NORTHWIND, features: ["send-rules"], sending };
}

function prepareRun(script: TestServerScript): Run {
  const home = prepareTestHome();
  homes.push(home.home);
  const server = new TestServer(test.info().outputPath("test-server"));
  server.write(script);
  return { userData: test.info().outputPath("user-data"), home, server };
}

function launch(
  { userData, home, server }: Run,
  use: (app: ElectronApplication) => Promise<void>,
): Promise<void> {
  return withApp(userData, use, { env: server.env, home });
}

async function openStorage(page: Page, scope?: string): Promise<void> {
  await page.goto(STORAGE_URL);
  await expect(page.getByRole("heading", { name: "Your tasks" })).toBeVisible();
  if (scope !== undefined) {
    const chosen = page.getByRole("radio", { name: scope, exact: true });
    await chosen.click();
    await expect(chosen).toBeChecked();
  }
}

function keep(page: Page, kind: string): Locator {
  return page.getByRole("combobox", { name: `Keep ${kind}` });
}

async function choose(
  page: Page,
  { control, option }: { control: Locator; option: string },
): Promise<void> {
  await control.click();
  await page.getByRole("option", { name: option, exact: true }).click();
}

function sentLine(page: Page, name: string): Locator {
  return page
    .getByRole("region", { name: /^(?:Sent to|What is sent)/u })
    .getByText(name, { exact: true })
    .locator("xpath=ancestor::div[contains(@class,'min-h-11')][1]");
}

function cutLabels(page: Page): Promise<string[]> {
  return page
    .locator("[data-slot=select-value]")
    .evaluateAll((labels) =>
      labels
        .filter((label) => label.scrollWidth > label.clientWidth)
        .map((label) => label.textContent),
    );
}

test("a default and a choice for one organization both survive a restart, and no label is cut", async () => {
  const run = prepareRun(NORTHWIND);
  await launch(run, async (app) => {
    const page = await connectedApp(app, "light");
    await openStorage(page);
    await choose(page, {
      control: keep(page, "Code copies of flow runs"),
      option: "Delete 30 days after archive",
    });
    expect(await cutLabels(page)).toEqual([]);
    await openStorage(page, "Northwind");
    await expect(keep(page, "Code copies of flow runs")).toHaveText(
      "Default (Delete 30 days after archive)",
    );
    expect(await cutLabels(page)).toEqual([]);
    await page.setViewportSize(NARROW);
    expect(await cutLabels(page)).toEqual([]);
    await choose(page, {
      control: keep(page, "Code copies of flow runs"),
      option: "Forever",
    });
    await expect(
      page.getByRole("button", { name: "Reset 1 choice" }),
    ).toBeVisible();
  });

  await launch(run, async (app) => {
    const page = await reopenApp(app);
    await openStorage(page);
    await expect(keep(page, "Code copies of flow runs")).toHaveText(
      "Delete 30 days after archive",
    );
    await expect(page.getByText("Different for Northwind")).toBeVisible();
    await openStorage(page, "Northwind");
    await expect(keep(page, "Code copies of flow runs")).toHaveText("Forever");
  });
});

test("each scope shows the size of its own tasks only, and Default shows them all", async () => {
  const run = prepareRun(NORTHWIND);
  await launch(run, async (app) => {
    await connectedApp(app, "light");
  });
  const [inNorthwind, inPersonal] = [IN_NORTHWIND, IN_PERSONAL].map((task) =>
    storeTaskFiles(run, [task]),
  );
  seedTasks(run.userData, inNorthwind ?? [], scriptedIdentity(EMAIL));
  seedTasks(run.userData, inPersonal ?? []);

  await launch(run, async (app) => {
    const page = await reopenApp(app);
    const ignored = page
      .getByRole("link", { name: "Files git ignores", exact: true })
      .locator("xpath=ancestor::div[contains(@class,'min-h-11')][1]");
    await openStorage(page);
    await expect(ignored).toContainText("8 MB");
    await openStorage(page, "Northwind");
    await expect(ignored).toContainText("3 MB");
    await openStorage(page, "Personal tasks");
    await expect(ignored).toContainText("5 MB");
    await expect(page.getByText("are never sent.")).toBeVisible();
  });
});

test("what the organization requires or does not accept is locked, and the rest stays a choice", async () => {
  const run = prepareRun(
    northwindWith({
      rules: { side: "required", costs: "never", documents: "choice" },
      full: [],
      revision: 1,
    }),
  );
  await launch(run, async (app) => {
    const page = await connectedApp(app, "light");
    await openStorage(page, "Northwind");
    await expect(sentLine(page, "Subagents and large results")).toContainText(
      "Required by Northwind",
    );
    await expect(sentLine(page, "Costs")).toContainText(
      "Not accepted by Northwind",
    );
    await expect(
      page.getByRole("combobox", { name: "Costs", exact: true }),
    ).toHaveCount(0);
    const documents = page.getByRole("combobox", {
      name: "Documents",
      exact: true,
    });
    await choose(page, { control: documents, option: "Do not send" });
    await expect(documents).toHaveText("Do not send");
    await expectNoAccessibilityViolations(page, { electron: true });

    await openStorage(page);
    await expect(sentLine(page, "Costs")).toContainText(
      "Not accepted by Northwind.",
    );
    await expect(sentLine(page, "Documents")).toContainText(
      "You chose otherwise for Northwind.",
    );
  });
});
