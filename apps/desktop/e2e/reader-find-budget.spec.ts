import { expect, test } from "@playwright/test";

import { recordPerfFigure } from "../../../scripts/test-env/perf-figures.mts";
import { cleanCreatedTasks, createTask } from "./created-task.js";
import { sendKeys, chord } from "./key-events.js";
import { TIMING_TAG, withApp } from "./launch-app.js";
import { fakeClaude } from "./new-task-screen.js";
import {
  reader,
  taskDocumentRow,
  taskPanel,
  writeTaskDocument,
} from "./reader-screen.js";

const WINDOW = { width: 1440, height: 900 };
const KEYSTROKE_MS = 16;
const WAITS = "__verdiktFindWaits";
const EVERY_KEYSTROKE_CHANGES_THE_COUNT = ["qa", "b", "c", "d", "e", "f", "g"];

test.afterEach(() => {
  cleanCreatedTasks();
});

function research(lines: number): string {
  const text: string[] = ["# Research: rate limiting on the public API", ""];
  for (let index = 1; text.length < lines; index += 1) {
    text.push(
      index % 10 === 0
        ? `## Group ${index}`
        : `Paragraph ${index} reads the router, the auth middleware and every handler.`,
      "",
    );
  }
  for (
    let rung = 1;
    rung <= EVERY_KEYSTROKE_CHANGES_THE_COUNT.length;
    rung += 1
  ) {
    text.push(EVERY_KEYSTROKE_CHANGES_THE_COUNT.slice(0, rung).join(""), "");
  }
  return text.join("\n");
}

test(
  "a keystroke in the find bar updates its counter in under 16 ms on a .md of 3,000 lines",
  { tag: TIMING_TAG },
  async () => {
    await withApp(
      test.info().outputPath("user-data"),
      async (app) => {
        const page = await app.firstWindow();
        await page.setViewportSize(WINDOW);
        const { taskFolder } = await createTask(app, page, "Find fast");
        writeTaskDocument(taskFolder, "research.md", research(3000));
        await taskDocumentRow(page, "research.md").getByRole("link").click();
        await expect(reader(page, "research.md")).toBeVisible();
        await sendKeys(app, chord("f", ["meta"]));
        const bar = taskPanel(page).getByRole("search");
        await expect(bar.getByRole("textbox")).toBeFocused();
        await bar
          .getByRole("textbox")
          .fill(EVERY_KEYSTROKE_CHANGES_THE_COUNT[0] ?? "");
        await expect(bar).toContainText("of");

        await bar.evaluate((element, record) => {
          const input = element.querySelector("input");
          const counter = element.querySelector("[aria-live]");
          const waits: number[] = [];
          Reflect.set(window, record, waits);
          let started = 0;
          let before = counter?.textContent ?? "";
          input?.addEventListener(
            "input",
            () => {
              started = performance.now();
              before = counter?.textContent ?? "";
            },
            { capture: true },
          );
          if (counter === null) return;
          new MutationObserver(() => {
            if (started === 0 || counter.textContent === before) return;
            waits.push(performance.now() - started);
            started = 0;
          }).observe(counter, {
            childList: true,
            characterData: true,
            subtree: true,
          });
        }, WAITS);
        await page.keyboard.type(
          EVERY_KEYSTROKE_CHANGES_THE_COUNT.slice(1).join(""),
          { delay: 120 },
        );
        await expect(bar).toContainText("of");
        const waits = await page.evaluate(
          (record) => Reflect.get(window, record) as number[],
          WAITS,
        );
        const slowest = Math.max(-1, ...waits);
        recordPerfFigure({
          name: "Reader find: count after a keystroke (max of 6)",
          value: slowest,
          budget: KEYSTROKE_MS,
        });

        expect(waits).toHaveLength(6);
        expect(slowest).toBeGreaterThan(0);
        expect(slowest).toBeLessThan(KEYSTROKE_MS);
      },
      { env: fakeClaude() },
    );
  },
);
