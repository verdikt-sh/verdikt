import { execFileSync } from "node:child_process";
import { readdirSync, realpathSync } from "node:fs";
import { dirname, join } from "node:path";

import { expect, type Locator, type Page, test } from "@playwright/test";

import { commentOnDocument } from "./comments-screen.js";
import { cleanCreatedTasks, createTask } from "./created-task.js";
import { pdfOf, pngOf, writeTaskFile } from "./drawn-files.js";
import { installFakeOpen } from "./fake-open.js";
import { withApp } from "./launch-app.js";
import { fakeClaude } from "./new-task-screen.js";
import { writeTaskDocument } from "./reader-screen.js";
import { homeOf } from "./script-tasks.js";
import { openApp, sidebar } from "./server-screen.js";
import { openSessionView } from "./session-screen.js";

const TITLE = "Throttle the tokens";
const FOLDER = "throttle-the-tokens";
const PLAN = ["# The plan", "", "We throttle every token by key.", ""].join(
  "\n",
);
const REPORT = "<!doctype html><title>Report</title><p>Tokens throttled.</p>";
const QUOTE = "throttle every token";
const DIAGRAM = pngOf(4, 3);
const SPEC = pdfOf(2);
const EXPORT_NAME = /^verdikt-export-\d{4}-\d{2}-\d{2}\.zip$/u;

test.afterEach(() => {
  cleanCreatedTasks();
});

function toast(page: Page, text: string): Locator {
  return page.locator("[data-sonner-toast]").filter({ hasText: text });
}

function exportsIn(downloads: string): string[] {
  return readdirSync(downloads).filter((name) => EXPORT_NAME.test(name));
}

function entriesOf(zip: string): string[] {
  return execFileSync("/usr/bin/unzip", ["-Z1", zip], { encoding: "utf8" })
    .split("\n")
    .filter((line) => line !== "");
}

function entryOf(zip: string, path: string): string {
  return execFileSync("/usr/bin/unzip", ["-p", zip, path], {
    encoding: "utf8",
  });
}

function bytesOf(zip: string, path: string): Buffer {
  return execFileSync("/usr/bin/unzip", ["-p", zip, path]);
}

test("Export writes a zip of the solo work into Downloads and Show in Finder, or in folder, reveals it", async () => {
  const fake = installFakeOpen(test.info().outputPath("fake-open"));
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await openApp(app, "light");
      const created = await createTask(app, page, TITLE);
      await openSessionView(page, created, TITLE);
      writeTaskDocument(created.taskFolder, "plan.md", PLAN);
      writeTaskDocument(created.taskFolder, "report.html", REPORT);
      writeTaskFile(created.taskFolder, "diagram.png", DIAGRAM);
      writeTaskFile(created.taskFolder, "spec.pdf", SPEC);
      await commentOnDocument(page, {
        taskId: created.taskId,
        name: "plan.md",
        quotes: [QUOTE],
      });
      const home = await homeOf(app);
      const downloads = join(home, "Downloads");

      await sidebar(page)
        .locator("footer")
        .getByRole("link", { name: /^Personal/u })
        .click();
      await page.getByRole("button", { name: "Export a copy" }).click();

      const done = toast(page, "Exported a copy of your work");
      await expect(done).toContainText("~/Downloads/verdikt-export-");
      await expect.poll(() => exportsIn(downloads)).toHaveLength(1);
      const [name = ""] = exportsIn(downloads);
      await expect(done).toContainText(`~/Downloads/${name}`);
      expect(
        readdirSync(downloads).filter((file) => file.endsWith(".partial")),
      ).toEqual([]);
      const zip = join(downloads, name);
      expect(entriesOf(zip)).toEqual(
        expect.arrayContaining([
          `${FOLDER}/task.md`,
          `${FOLDER}/plan.md`,
          `${FOLDER}/report.html`,
          `${FOLDER}/diagram.png`,
          `${FOLDER}/spec.pdf`,
          "manifest.json",
        ]),
      );
      expect(entryOf(zip, `${FOLDER}/plan.md`)).toBe(PLAN);
      expect(bytesOf(zip, `${FOLDER}/diagram.png`).equals(DIAGRAM)).toBe(true);
      expect(bytesOf(zip, `${FOLDER}/spec.pdf`).equals(SPEC)).toBe(true);
      const manifest = entryOf(zip, "manifest.json");
      expect(manifest).not.toContain(home);
      expect(manifest).not.toContain(created.taskId);
      expect(JSON.parse(manifest)).toMatchObject({
        version: 1,
        tasks: [
          {
            folder: FOLDER,
            title: TITLE,
            documents: expect.arrayContaining([
              expect.objectContaining({ file: "plan.md" }),
              expect.objectContaining({
                file: "diagram.png",
                size: DIAGRAM.length,
              }),
              expect.objectContaining({ file: "spec.pdf", size: SPEC.length }),
            ]),
            threads: [{ file: "plan.md" }],
          },
        ],
      });

      await done
        .getByRole("button", {
          name:
            process.platform === "darwin" ? "Show in Finder" : "Show in folder",
        })
        .click();
      await expect.poll(() => fake.calls().length).toBe(1);
      const reveal = fake.calls()[0] ?? [];
      if (process.platform === "darwin") {
        expect(reveal[0]).toBe("-R");
        expect(realpathSync(reveal[1] ?? "")).toBe(realpathSync(zip));
      } else {
        expect(realpathSync(reveal[0] ?? "")).toBe(realpathSync(dirname(zip)));
      }
    },
    { env: { ...fakeClaude(), ...fake.env } },
  );
});
