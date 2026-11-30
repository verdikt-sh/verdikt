import {
  type ElectronApplication,
  expect,
  type Page,
  test,
} from "@playwright/test";
import { alive, hardKill, reportedArgv } from "@repo/host/test/process-probe";

import { recordPerfFigure } from "../../../scripts/test-env/perf-figures.mts";
import { fakeClaudeState } from "./fake-claude.js";
import { TIMING_TAG, withApp } from "./launch-app.js";
import {
  addGitRepository,
  openNewTask,
  submitSession,
} from "./new-task-screen.js";
import { repoWithoutLaunch, type ScriptRepo } from "./script-tasks.js";
import {
  claudeStarts,
  nextClaudeStart,
  sessionRow,
  sessionTerminal,
} from "./session-screen.js";
import { expectTerminalText, terminalScreen } from "./terminal-screen.js";

const FIRST = "Fix the login";
const SECOND = "Add a test for the expiry";
const FIRST_MARKER = "echo:marker-one";
const SECOND_MARKER = "echo:marker-two";
const SWITCHES = 20;
const RESTED_ROUNDS = 5;
const SETTLED_MS = 1500;
const PAINT_TIMEOUT_MS = 5000;

type Series = { name: string; latencies: number[] };

const scratch: ScriptRepo[] = [];
const leftovers: number[] = [];

test.afterEach(() => {
  for (const made of scratch.splice(0)) made.remove();
  hardKill(leftovers.splice(0));
});

function percentile(values: number[], share: number): number {
  const sorted = values.toSorted((a, b) => a - b);
  return (
    sorted[Math.max(0, Math.ceil(sorted.length * share) - 1)] ??
    Number.POSITIVE_INFINITY
  );
}

async function typeMarker(page: Page, marker: string): Promise<void> {
  await expectTerminalText(page, "fake claude");
  await page.keyboard.type(marker.replace("echo:", ""));
  await page.keyboard.press("Enter");
  await expectTerminalText(page, marker);
}

async function twoSessions(
  app: ElectronApplication,
  page: Page,
  platform: ScriptRepo,
): Promise<void> {
  await openNewTask(app, page);
  await addGitRepository(app, page, platform.root);
  await submitSession(page, FIRST);
  await typeMarker(page, FIRST_MARKER);
  await page
    .getByRole("tree", { name: "Tasks" })
    .getByRole("treeitem", { level: 2, name: "New session" })
    .click();
  await submitSession(page, SECOND);
  await typeMarker(page, SECOND_MARKER);
  await nextClaudeStart(1);
}

async function watchPaints(page: Page): Promise<void> {
  await page.evaluate(() => {
    const probe = window as unknown as {
      onTerminalPaint: (() => void) | undefined;
    };
    const prototype = WebGL2RenderingContext.prototype;
    for (const name of ["drawArrays", "drawElementsInstanced"] as const) {
      const draw = prototype[name] as (...args: unknown[]) => void;
      Object.defineProperty(prototype, name, {
        configurable: true,
        value(this: WebGL2RenderingContext, ...args: unknown[]) {
          const canvas = this.canvas;
          if (
            canvas instanceof HTMLCanvasElement &&
            canvas.isConnected &&
            canvas.closest('main[aria-label="Session"]') !== null
          ) {
            probe.onTerminalPaint?.();
          }
          draw.apply(this, args);
        },
      });
    }
  });
}

async function terminalNodes(page: Page): Promise<Record<string, unknown>> {
  const node = () =>
    page.evaluateHandle(() =>
      document.querySelector('main[aria-label="Session"] .xterm'),
    );
  await sessionRow(page, FIRST).click();
  await expectTerminalText(page, FIRST_MARKER);
  const first = await node();
  await sessionRow(page, SECOND).click();
  await expectTerminalText(page, SECOND_MARKER);
  const second = await node();
  return { [FIRST]: first, [SECOND]: second };
}

async function switchSeries(
  page: Page,
  { titles, nodes }: { titles: string[]; nodes: Record<string, unknown> },
): Promise<number[]> {
  return page.evaluate(
    async ({ names, shown, timeoutMs }) => {
      const probe = window as unknown as {
        onTerminalPaint: (() => void) | undefined;
      };
      const switchTo = (name: string, node: unknown) =>
        new Promise<number>((resolve, reject) => {
          const row = [
            ...document.querySelectorAll('[role="treeitem"][aria-level="2"]'),
          ].find((item) => item.getAttribute("aria-label") === name);
          const link = row?.querySelector("a");
          if (link === null || link === undefined) {
            reject(new Error(`no session row named ${name}`));
            return;
          }
          const timer = setTimeout(() => {
            probe.onTerminalPaint = undefined;
            reject(new Error(`${name} was not painted`));
          }, timeoutMs);
          const since = performance.now();
          probe.onTerminalPaint = () => {
            const main = document.querySelector('main[aria-label="Session"]');
            if (main === null || !main.contains(node as Node)) return;
            probe.onTerminalPaint = undefined;
            clearTimeout(timer);
            requestAnimationFrame(() => {
              resolve(performance.now() - since);
            });
          };
          link.click();
        });
      const latencies: number[] = [];
      for (const name of names) {
        latencies.push(await switchTo(name, shown[name]));
      }
      return latencies;
    },
    { names: titles, shown: nodes, timeoutMs: PAINT_TIMEOUT_MS },
  );
}

function alternating(count: number, from: string, to: string): string[] {
  return Array.from({ length: count }, (_, index) =>
    index % 2 === 0 ? to : from,
  );
}

test(
  "switching between two sessions paints the other one's terminal at any pace, its p99 recorded, without rebuilding it or starting claude again",
  { tag: TIMING_TAG },
  async () => {
    test.setTimeout(240_000);
    const platform = repoWithoutLaunch();
    scratch.push(platform);
    await withApp(test.info().outputPath("user-data"), async (app) => {
      const page = await app.firstWindow();
      await twoSessions(app, page, platform);
      const pids = reportedArgv(fakeClaudeState()).map(({ pid }) => pid);
      leftovers.push(...pids);
      expect(pids).toHaveLength(2);
      await watchPaints(page);
      const nodes = await terminalNodes(page);

      const series: Series[] = [
        { name: "settled", latencies: [] },
        { name: "back to back", latencies: [] },
        { name: "back after a rest", latencies: [] },
      ];
      for (const title of alternating(SWITCHES, SECOND, FIRST)) {
        await page.waitForTimeout(SETTLED_MS);
        series[0]?.latencies.push(
          ...(await switchSeries(page, { titles: [title], nodes })),
        );
      }
      series[1]?.latencies.push(
        ...(await switchSeries(page, {
          titles: alternating(SWITCHES, SECOND, FIRST),
          nodes,
        })),
      );
      for (let round = 0; round < RESTED_ROUNDS; round += 1) {
        const [away, back] =
          round % 2 === 0 ? [FIRST, SECOND] : [SECOND, FIRST];
        await page.waitForTimeout(SETTLED_MS);
        series[2]?.latencies.push(
          ...(await switchSeries(page, { titles: [away, back, away], nodes })),
        );
      }

      await expect(sessionTerminal(page)).toBeVisible();
      await expect(terminalScreen(page)).toContainText(FIRST_MARKER);
      expect(
        await page.evaluate(
          (node) =>
            document
              .querySelector('main[aria-label="Session"]')
              ?.contains(node as Node) === true,
          nodes[FIRST],
        ),
      ).toBe(true);
      expect(claudeStarts()).toHaveLength(2);
      expect(alive(pids)).toEqual(pids);
      for (const { name, latencies } of series) {
        process.stdout.write(
          `session switch, ${name}: p50 ${percentile(latencies, 0.5).toFixed(1)} ms, p99 ${percentile(latencies, 0.99).toFixed(1)} ms, max ${Math.max(...latencies).toFixed(1)} ms over ${String(latencies.length)} switches\n`,
        );
      }
      for (const { name, latencies } of series) {
        recordPerfFigure({
          name: `Session switch, ${name} (p99)`,
          value: percentile(latencies, 0.99),
        });
      }
      for (const { latencies } of series) {
        expect(percentile(latencies, 0.99)).toBeGreaterThan(0);
        expect(percentile(latencies, 0.99)).toBeLessThan(
          Number.POSITIVE_INFINITY,
        );
      }
    });
  },
);
