import {
  type ElectronApplication,
  expect,
  type Locator,
  type Page,
  test,
} from "@playwright/test";

import { recordPerfFigure } from "../../../scripts/test-env/perf-figures.mts";
import { withCoresAwake } from "./awake-cores.js";
import { answeredAtLoad, hostCalls, watchHostCalls } from "./host-calls.js";
import { TIMING_TAG, withApp } from "./launch-app.js";
import { mockupTasks } from "./mockup-tasks.js";

type KeyEvent = {
  type: "keyDown" | "char" | "keyUp";
  keyCode: string;
  modifiers: "meta"[];
};

type Keystroke = {
  key: string;
  script: number;
  frame: number;
  shownAfterScript: string;
  shownAfterFrame: string;
};

const MANY_TASKS = mockupTasks(5000);
const TASK_VIEW = /\/tasks\/[0-9a-f-]{36}$/u;
const QUERY = "rate limt";
const FIRST_TASK = "Rate limiting on the public API";
const FIRST_TASK_REPO = "platform";
const FIRST_TASK_OPTION = "task:00000000-0000-4000-8000-000000000000";
const TASKS_SHOWN = 5;
const SESSIONS_SHOWN = 4;
const ARCHIVED_SHOWN = 4;
const GO_TO_SHOWN = 4;
const CREATE_SHOWN = 2;
const ACTIONS_SHOWN = 7;
const ROWS_AT_MOST =
  TASKS_SHOWN +
  SESSIONS_SHOWN +
  ARCHIVED_SHOWN +
  GO_TO_SHOWN +
  CREATE_SHOWN +
  ACTIONS_SHOWN;
const LONG_TASKS = "__commandMenuLongTasks";
const KEYSTROKES = "__commandMenuKeystrokes";
const TIMED_QUERIES = ["rate limt", "widgt dark", "fix flaky", "zzgl"];
const KEYSTROKE_BUDGET_MS = 16;
const SETTLE_MS = 100;
const WARM_UP_MS = 1000;
const ROUNDS = 3;

const BACKSPACE: KeyEvent[] = [
  { type: "keyDown", keyCode: "Backspace", modifiers: [] },
  { type: "keyUp", keyCode: "Backspace", modifiers: [] },
];

const COMMAND_K: KeyEvent[] = [
  { type: "keyDown", keyCode: "k", modifiers: ["meta"] },
  { type: "keyUp", keyCode: "k", modifiers: ["meta"] },
];

function sendKeys(app: ElectronApplication, events: KeyEvent[]) {
  return app.evaluate(({ BrowserWindow }, sent) => {
    const contents = BrowserWindow.getAllWindows()[0]?.webContents;
    for (const event of sent) {
      contents?.sendInputEvent(event);
    }
  }, events);
}

function keystroke(char: string): KeyEvent[] {
  const keyCode = char === " " ? "Space" : char;
  return [
    { type: "keyDown", keyCode, modifiers: [] },
    { type: "char", keyCode: char, modifiers: [] },
    { type: "keyUp", keyCode, modifiers: [] },
  ];
}

function commandMenu(page: Page): Locator {
  return page.getByRole("dialog", { name: "Command menu" });
}

async function watchLongTasks(page: Page): Promise<void> {
  await page.evaluate((record) => {
    const entries: PerformanceEntry[] = [];
    Reflect.set(window, record, entries);
    new PerformanceObserver((list) => {
      entries.push(...list.getEntries());
    }).observe({ type: "longtask" });
  }, LONG_TASKS);
}

function longTasksSeen(page: Page): Promise<number> {
  return page.evaluate(
    (record) =>
      new Promise<number>((resolve) => {
        setTimeout(() => {
          resolve((Reflect.get(window, record) as PerformanceEntry[]).length);
        }, 500);
      }),
    LONG_TASKS,
  );
}

async function watchKeystrokes(page: Page): Promise<void> {
  await page.evaluate((record) => {
    const keystrokes: Keystroke[] = [];
    Reflect.set(window, record, keystrokes);
    const span = { since: 0, open: false };
    const startSpan = () => {
      if (!span.open) {
        span.open = true;
        span.since = performance.now();
      }
    };
    const endSpanOnceHandled = () => {
      const latest = keystrokes.at(-1);
      queueMicrotask(() => {
        if (span.open && latest !== undefined) {
          span.open = false;
          latest.script += performance.now() - span.since;
          latest.shownAfterScript =
            document.querySelector('[role="listbox"]')?.textContent ?? "";
        }
      });
    };
    const measureFrame = () => {
      const latest = keystrokes.at(-1);
      requestAnimationFrame(() => {
        const frameStart = performance.now();
        const channel = new MessageChannel();
        channel.port1.addEventListener(
          "message",
          () => {
            if (latest !== undefined) {
              latest.frame = performance.now() - frameStart;
              latest.shownAfterFrame =
                document.querySelector('[role="listbox"]')?.textContent ?? "";
            }
          },
          { once: true },
        );
        channel.port1.start();
        channel.port2.postMessage(null);
      });
    };
    window.addEventListener(
      "keydown",
      (event) => {
        keystrokes.push({
          key: event.key,
          script: 0,
          frame: 0,
          shownAfterScript: "",
          shownAfterFrame: "",
        });
        startSpan();
      },
      true,
    );
    window.addEventListener(
      "input",
      () => {
        startSpan();
        measureFrame();
      },
      true,
    );
    window.addEventListener("keydown", endSpanOnceHandled);
    window.addEventListener("input", endSpanOnceHandled);
  }, KEYSTROKES);
}

function keystrokesSeen(page: Page): Promise<Keystroke[]> {
  return page.evaluate(
    (record) => Reflect.get(window, record) as Keystroke[],
    KEYSTROKES,
  );
}

async function typeAndDelete(
  app: ElectronApplication,
  page: Page,
): Promise<number> {
  let sent = 0;
  for (const query of TIMED_QUERIES) {
    for (const char of query) {
      await sendKeys(app, keystroke(char));
      await page.waitForTimeout(SETTLE_MS);
    }
    await expect(page.getByRole("combobox")).toHaveValue(query);
    for (let left = query.length; left > 0; left -= 1) {
      await sendKeys(app, BACKSPACE);
      await page.waitForTimeout(SETTLE_MS);
    }
    await expect(page.getByRole("combobox")).toHaveValue("");
    sent += 2 * query.length;
  }
  return sent;
}

function medianOfRounds(
  keystrokes: readonly Keystroke[],
  perRound: number,
): { key: string; ms: number }[] {
  return keystrokes.slice(0, perRound).map(({ key }, position) => {
    const rounds = keystrokes
      .filter((_unused, index) => index % perRound === position)
      .map(({ script, frame }) => script + frame)
      .toSorted((first, second) => first - second);
    return { key, ms: rounds[Math.floor(rounds.length / 2)] ?? Infinity };
  });
}

test("⌘K over 5000 tasks opens with no host call, searches with one call for the archives and no long task, and mounts few rows", async () => {
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await watchHostCalls(app);
      await expect(page).toHaveURL(TASK_VIEW);
      await expect
        .poll(() => answeredAtLoad(page, ["task.list", "skill.list"]))
        .toBe(true);
      expect(
        await page.evaluate(() =>
          PerformanceObserver.supportedEntryTypes.includes("longtask"),
        ),
      ).toBe(true);

      const before = (await hostCalls(page)).length;
      await watchLongTasks(page);
      await sendKeys(app, COMMAND_K);
      await expect(commandMenu(page)).toBeVisible();
      await expect(page.getByRole("combobox")).toBeFocused();
      await expect(
        commandMenu(page).getByRole("group", { name: "Go to" }),
      ).toBeVisible();
      expect((await hostCalls(page)).length).toBe(before);

      let typed = "";
      for (const char of QUERY) {
        typed += char;
        await sendKeys(app, keystroke(char));
        await expect(page.getByRole("combobox")).toHaveValue(typed);
        await expect(
          commandMenu(page).getByRole("option").first(),
        ).toBeVisible();
        expect(
          await commandMenu(page).getByRole("option").count(),
        ).toBeLessThanOrEqual(ROWS_AT_MOST);
      }

      expect(await longTasksSeen(page)).toBe(0);
      expect(
        (await hostCalls(page)).slice(before).map(({ procedure }) => procedure),
      ).toEqual(["task.archived"]);
      const first = commandMenu(page).getByRole("option").first();
      await expect(first).toHaveAttribute("data-value", FIRST_TASK_OPTION);
      await expect(first).toHaveText(`${FIRST_TASK}${FIRST_TASK_REPO}`);
    },
    { seed: MANY_TASKS },
  );
});

test(
  "⌘K over 5000 tasks shows its results in under 16 ms of main thread work per keystroke, typing and deleting, at the median of three rounds",
  { tag: TIMING_TAG },
  async () => {
    await withApp(
      test.info().outputPath("user-data"),
      async (app) => {
        const page = await app.firstWindow();
        await expect(page).toHaveURL(TASK_VIEW);
        await sendKeys(app, COMMAND_K);
        await expect(page.getByRole("combobox")).toBeFocused();
        await expect(
          commandMenu(page).getByRole("group", { name: "Go to" }),
        ).toBeVisible();
        await page.waitForTimeout(WARM_UP_MS);
        await watchKeystrokes(page);

        const perRound = await withCoresAwake(async () => {
          let typed = 0;
          for (let round = 0; round < ROUNDS; round += 1) {
            typed = await typeAndDelete(app, page);
          }
          return typed;
        });

        const keystrokes = await keystrokesSeen(page);
        expect(keystrokes).toHaveLength(ROUNDS * perRound);
        expect(
          keystrokes.filter(
            ({ shownAfterScript, shownAfterFrame }) =>
              shownAfterScript !== shownAfterFrame,
          ),
        ).toEqual([]);
        expect(
          new Set(keystrokes.map(({ shownAfterScript }) => shownAfterScript))
            .size,
        ).toBeGreaterThan(TIMED_QUERIES.length);
        const medians = medianOfRounds(keystrokes, perRound);
        recordPerfFigure({
          name: "⌘K over 5,000 tasks: main thread per keystroke (max of the per-key medians of 3 rounds)",
          value: Math.max(...medians.map(({ ms }) => ms)),
          budget: KEYSTROKE_BUDGET_MS,
        });
        expect(medians.filter(({ ms }) => ms >= KEYSTROKE_BUDGET_MS)).toEqual(
          [],
        );
      },
      { seed: MANY_TASKS },
    );
  },
);
