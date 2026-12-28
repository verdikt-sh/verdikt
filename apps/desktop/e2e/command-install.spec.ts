import { execFile } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";

import { expect, type Locator, type Page, test } from "@playwright/test";

import { prepareTestHome } from "../../../scripts/test-env/isolated-env.mts";
import { type TestHome, withApp } from "./launch-app.js";

const GENERAL_URL = "verdikt-app://app/settings/general";
const TITLE = "Fix the login redirect";
const SYSTEM_PATH = "/usr/bin:/bin";
const EXECUTABLE = 0o755;

type Ran = { exit: number; out: string; err: string };

let home: TestHome;

test.beforeEach(() => {
  home = prepareTestHome();
});

test.afterEach(() => {
  rmSync(home.home, { recursive: true, force: true });
});

function folder(): string {
  return join(home.home, ".local", "bin");
}

function installed(): string[] {
  return existsSync(folder())
    ? readdirSync(folder()).filter((name) => name.startsWith("verdikt"))
    : [];
}

function launcher(): string {
  return join(folder(), installed()[0] ?? "nothing-installed");
}

function run(...argv: readonly string[]): Promise<Ran> {
  return new Promise((resolve) => {
    execFile(
      launcher(),
      [...argv],
      { env: { HOME: home.home, PATH: SYSTEM_PATH } },
      (error, out, err) => {
        const code: unknown = error === null ? 0 : error.code;
        resolve({ exit: typeof code === "number" ? code : -1, out, err });
      },
    );
  });
}

function launchOptions() {
  return {
    home,
    env: { PATH: `${folder()}:${SYSTEM_PATH}` },
    seed: [{ title: TITLE, sessions: [{ title: "Plan" }] }],
  };
}

function commandLine(page: Page): Locator {
  return page.locator("[data-setting]").filter({ hasText: "Command line" });
}

async function openGeneral(page: Page): Promise<Locator> {
  await page.goto(GENERAL_URL);
  const line = commandLine(page);
  await expect(line).toBeVisible();
  return line;
}

test("the command is installed and removed from Settings, and speaks to this app", async () => {
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const line = await openGeneral(await app.firstWindow());
      await line.getByRole("button", { name: "Install" }).click();
      await expect(line.getByRole("button", { name: "Remove" })).toBeVisible();
      expect(installed()).toHaveLength(1);

      const listed = await run("task", "list");
      expect(listed).toMatchObject({ exit: 0, err: "" });
      expect(listed.out).toContain(TITLE);

      await line.getByRole("button", { name: "Remove" }).click();
      await expect(line.getByRole("button", { name: "Install" })).toBeVisible();
      expect(installed()).toEqual([]);
    },
    launchOptions(),
  );
});

test("a command that starts another copy is repaired, another program is left alone", async () => {
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await app.firstWindow();
      const line = await openGeneral(page);
      await line.getByRole("button", { name: "Install" }).click();
      await expect(line.getByRole("button", { name: "Remove" })).toBeVisible();
      const file = launcher();
      const good = readFileSync(file, "utf8");

      writeFileSync(file, good.replace(/^app='.*'$/mu, "app='/gone/Verdikt'"));
      await expect(run("task", "list")).resolves.toMatchObject({
        exit: 4,
        err: expect.stringContaining("no longer at /gone/Verdikt"),
      });
      await openGeneral(page);
      await line.getByRole("button", { name: "Repair" }).click();
      await expect(line.getByRole("button", { name: "Remove" })).toBeVisible();
      expect(readFileSync(file, "utf8")).toBe(good);

      const other = "#!/bin/sh\necho another program\n";
      mkdirSync(folder(), { recursive: true });
      writeFileSync(file, other, { mode: EXECUTABLE });
      await openGeneral(page);
      await expect(line).toContainText(file);
      await expect(line.getByRole("button")).toHaveCount(0);
      expect(readFileSync(file, "utf8")).toBe(other);
    },
    launchOptions(),
  );
});

test("the command shows a task in the window, then quits the app without a second question", async () => {
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await app.firstWindow();
      const line = await openGeneral(page);
      await line.getByRole("button", { name: "Install" }).click();
      await expect(line.getByRole("button", { name: "Remove" })).toBeVisible();

      await expect(run("app", "show", TITLE)).resolves.toMatchObject({
        exit: 0,
      });
      await expect(page).toHaveURL(/\/tasks\/[0-9a-f-]{36}/u);

      await expect(run("app", "quit")).resolves.toMatchObject({ exit: 2 });
      const gone = new Promise<void>((resolve) => {
        app.process().once("exit", () => {
          resolve();
        });
      });
      await expect(run("app", "quit", "--yes")).resolves.toEqual({
        exit: 0,
        out: "Quitting Verdikt.\n",
        err: "",
      });
      await gone;
      await expect(run("task", "list")).resolves.toMatchObject({
        exit: 4,
        err: expect.stringContaining("Verdikt is not open"),
      });
      await expect(run("help", "task")).resolves.toMatchObject({ exit: 0 });
    },
    launchOptions(),
  );
});
