import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { expect, type Page, test } from "@playwright/test";

import { median } from "../../../scripts/perf/benchmark.mts";
import { recordPerfFigure } from "../../../scripts/test-env/perf-figures.mts";
import { createGitRepo } from "./git-repo.js";
import { withApp } from "./launch-app.js";
import {
  addGitRepository,
  flowOption,
  openNewTask,
  outsideAnyRepo,
  pressNewTask,
  removeScratch,
} from "./new-task-screen.js";
import { commitAll } from "./script-tasks.js";

const LAUNCHES = 5;
const SHOWN_TIMEOUT_MS = 20_000;
const FLOW = "steps:\n  - run: ./say.sh\n    id: say\n";
const SAY = '#!/bin/sh\necho "the step ran"\n';

type Launch = { taskPage: number; firstStep: number };

test.afterAll(() => {
  removeScratch();
});

function repoWithFlow(): string {
  const root = createGitRepo(outsideAnyRepo("platform"));
  mkdirSync(join(root, ".verdikt", "flows"), { recursive: true });
  writeFileSync(join(root, ".verdikt", "flows", "ship.yaml"), FLOW);
  writeFileSync(join(root, "say.sh"), SAY, { mode: 0o755 });
  commitAll(root, "add a flow");
  return root;
}

function launchTimed(page: Page): Promise<Launch> {
  return page.evaluate(
    (timeoutMs) =>
      new Promise<Launch>((resolve, reject) => {
        const launch = [...document.querySelectorAll("button")].find((button) =>
          button.textContent.startsWith("Launch"),
        );
        if (launch === undefined) {
          reject(new Error("New task shows no Launch"));
          return;
        }
        const shows = (area: string): boolean =>
          document.querySelector(`[aria-label="${area}"]`) !== null;
        let taskPage: number | null = null;
        const since = performance.now();
        const timer = setTimeout(() => {
          observer.disconnect();
          reject(new Error("the first step was not shown"));
        }, timeoutMs);
        const observer = new MutationObserver(() => {
          if (taskPage === null && shows("Task")) {
            requestAnimationFrame(() => {
              taskPage ??= performance.now() - since;
            });
          }
          if (shows("Step")) {
            observer.disconnect();
            clearTimeout(timer);
            requestAnimationFrame(() => {
              if (taskPage === null) {
                reject(new Error("the task page was never shown"));
                return;
              }
              resolve({ taskPage, firstStep: performance.now() - since });
            });
          }
        });
        observer.observe(document.body, { childList: true, subtree: true });
        launch.click();
      }),
    SHOWN_TIMEOUT_MS,
  );
}

test("Launch opens the page of the task, then the first step of the flow, both times recorded", async () => {
  const root = repoWithFlow();
  await withApp(test.info().outputPath("user-data"), async (app) => {
    const page = await app.firstWindow();
    const step = page.getByRole("region", { name: "Step" });
    const offered = async (): Promise<void> => {
      await pressNewTask(app);
      await flowOption(page, "/ship").click();
      await expect(
        page.getByRole("button", { name: /^Launch/u }),
      ).toBeEnabled();
    };
    await openNewTask(app, page);
    await addGitRepository(app, page, root);
    await offered();
    await page.getByRole("button", { name: /^Launch/u }).click();
    await page.getByRole("button", { name: "Trust and start" }).click();
    await expect(step).toContainText("the step ran");

    const launches: Launch[] = [];
    for (let count = 0; count < LAUNCHES; count += 1) {
      await offered();
      launches.push(await launchTimed(page));
      await expect(step).toContainText("the step ran");
    }

    const taskPage = median(launches.map((launch) => launch.taskPage));
    const firstStep = median(launches.map((launch) => launch.firstStep));
    process.stdout.write(
      `flow launch: ${taskPage.toFixed(1)} ms to the task page, ${firstStep.toFixed(1)} ms to the first step (medians of ${String(LAUNCHES)})\n`,
    );
    recordPerfFigure({
      name: `Flow launch to the task page (median of ${String(LAUNCHES)})`,
      value: taskPage,
    });
    recordPerfFigure({
      name: `Flow launch to the first step (median of ${String(LAUNCHES)})`,
      value: firstStep,
    });
    for (const launch of launches) {
      expect(launch.taskPage).toBeGreaterThan(0);
      expect(launch.firstStep).toBeGreaterThan(launch.taskPage);
    }
  });
});
