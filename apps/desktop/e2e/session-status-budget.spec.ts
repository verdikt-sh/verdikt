import {
  type ElectronApplication,
  expect,
  type Page,
  test,
} from "@playwright/test";

import { recordPerfFigure } from "../../../scripts/test-env/perf-figures.mts";
import {
  coreShareAtRest,
  physicalFootprintMb,
  verdiktPids,
} from "./app-footprint.js";
import { PACKAGED_TAG, TIMING_TAG, withApp } from "./launch-app.js";
import {
  startRecordingRenders,
  stopRecordingRenders,
  windowRecordingRenders,
} from "./render-budget.js";
import { rest, windowCountingCallbacks } from "./rest-budget.js";
import type { ScriptRepo } from "./script-tasks.js";
import { sessionRow } from "./session-screen.js";
import {
  addHookedSession,
  comeBackToTheApp,
  glyphOf,
  headerGlyph,
  leaveTheApp,
  showTaskView,
  startHookedSession,
  taskNeedsYou,
  taskRow,
  typeHook,
} from "./session-status-screen.js";
import {
  echoLatencies,
  HEAVY_SQL,
  installTerminalProbe,
  openProbedTerminal,
  percentile99,
  readTerminal,
  typeInto,
} from "./terminal-probe.js";
import { terminalScreen } from "./terminal-screen.js";

const TITLE = "Session 1";
const TITLE_ROW_NOT_SESSION_10 = /^Session 1$/u;
const SESSIONS = 10;
const CPU_WINDOW_MS = 10_000;
const REST_WINDOWS = 3;
const KEYSTROKES = 100;
const FLOOD_PAIRS = 1000;
const FLOOD_BODY_BYTES = 2048;
const MANY_SESSIONS_TIMEOUT_MS = 240_000;
const FLOOD_TIMEOUT_MS = 60_000;
const FLOODED_ECHO_TIMEOUT_MS = 120_000;

const scratch: ScriptRepo[] = [];

test.afterEach(() => {
  for (const made of scratch.splice(0)) made.remove();
});

async function startIdleSessions(
  app: ElectronApplication,
  page: Page,
): Promise<void> {
  scratch.push(await startHookedSession(app, page, TITLE));
  for (let index = 2; index <= SESSIONS; index += 1) {
    await addHookedSession(page, `Session ${String(index)}`);
  }
  await expect(
    page
      .getByRole("tree", { name: "Tasks" })
      .getByRole("treeitem", { level: 2, name: /^Session \d+$/u }),
  ).toHaveCount(SESSIONS);
}

test("a status change renders only the session's row and the header, and the task's row when its bold flips", async () => {
  await withApp(test.info().outputPath("user-data"), async (app) => {
    const page = await windowRecordingRenders(app);
    scratch.push(await startHookedSession(app, page, TITLE));
    await typeHook(page, "UserPromptSubmit", { prompt: TITLE });
    await expect(headerGlyph(page)).toHaveAccessibleName("Working");
    const row = sessionRow(page, TITLE);
    const header = page.getByRole("banner");

    await startRecordingRenders(page);
    await typeHook(page, "Stop");
    await expect(headerGlyph(page)).toHaveCount(0);
    const ended = await stopRecordingRenders(page, [row, header]);

    await startRecordingRenders(page);
    await typeHook(page, "UserPromptSubmit", { prompt: TITLE });
    await expect(headerGlyph(page)).toHaveAccessibleName("Working");
    const started = await stopRecordingRenders(page, [row, header]);

    await leaveTheApp(page);
    await startRecordingRenders(page);
    await typeHook(page, "Stop");
    await expect(glyphOf(row)).toHaveAccessibleName("Unread");
    await expect(taskNeedsYou(page, TITLE)).toBeVisible();
    const unread = await stopRecordingRenders(page, [
      row,
      header,
      taskRow(page, TITLE),
    ]);
    await comeBackToTheApp(page);

    for (const renders of [ended, started, unread]) {
      expect(renders.count).toBeGreaterThan(0);
      expect(renders.outside).toEqual([]);
    }
  });
});

test("ten idle sessions run nothing at rest, and a working one only waves its glyph", async () => {
  test.setTimeout(MANY_SESSIONS_TIMEOUT_MS);
  await withApp(test.info().outputPath("user-data"), async (app) => {
    const page = await windowCountingCallbacks(app);
    await startIdleSessions(app, page);
    await showTaskView(page, TITLE);

    expect(await rest(page)).toEqual({
      callbacks: 0,
      animations: 0,
      glyphAnimations: 0,
    });

    await sessionRow(page, TITLE_ROW_NOT_SESSION_10).click();
    await expect(terminalScreen(page)).toBeVisible();
    await typeHook(page, "UserPromptSubmit", { prompt: TITLE });
    await showTaskView(page, TITLE);
    await expect(
      glyphOf(sessionRow(page, TITLE_ROW_NOT_SESSION_10)),
    ).toHaveAccessibleName("Working");

    const working = await rest(page);
    expect(working.callbacks).toBe(0);
    expect(working.glyphAnimations).toBeGreaterThan(0);
    expect(working.animations).toBe(working.glyphAnimations);
  });
});

test.describe("the app's footprint", () => {
  test.skip(process.platform !== "darwin", "top reads the footprint on macOS");

  test(
    "ten idle sessions: the app's memory and its CPU at rest are recorded",
    { tag: TIMING_TAG },
    async () => {
      test.setTimeout(MANY_SESSIONS_TIMEOUT_MS);
      await withApp(test.info().outputPath("user-data"), async (app) => {
        const page = await app.firstWindow();
        await startIdleSessions(app, page);
        await showTaskView(page, TITLE);

        const share = await coreShareAtRest(app, {
          windowMs: CPU_WINDOW_MS,
          windows: REST_WINDOWS,
        });
        const memoryMb = physicalFootprintMb(await verdiktPids(app));
        process.stdout.write(
          `ten idle sessions: ${memoryMb.toFixed(1)} MB, ${(share * 100).toFixed(2)}% of a core\n`,
        );
        recordPerfFigure({
          name: "Ten idle sessions: memory footprint (one sample)",
          value: memoryMb,
          unit: "MB",
        });
        recordPerfFigure({
          name: "Ten idle sessions: CPU at rest (lowest of 3 windows of 10 s)",
          value: share * 100,
          unit: "% of a core",
        });

        expect(memoryMb).toBeGreaterThan(0);
        expect(memoryMb).toBeLessThan(Number.POSITIVE_INFINITY);
        expect(share).toBeGreaterThan(0);
        expect(share).toBeLessThan(Number.POSITIVE_INFINITY);
      });
    },
  );
});

test(
  "records the echo while the host runs heavy SQL and a session floods it with hooks",
  { tag: [PACKAGED_TAG, TIMING_TAG] },
  async () => {
    test.setTimeout(FLOODED_ECHO_TIMEOUT_MS);
    await withApp(
      test.info().outputPath("user-data"),
      async (app) => {
        const page = await app.firstWindow();
        scratch.push(
          await startHookedSession(app, page, TITLE, {
            timeout: FLOOD_TIMEOUT_MS,
          }),
        );
        await installTerminalProbe(page, test.info().outputPath("probe"));
        const probed = await openProbedTerminal(page);
        await typeInto(page, probed, "warm\r");
        await expect
          .poll(async () => (await readTerminal(page, probed)).output)
          .toContain("echo:warm");

        await page.keyboard.type(
          `hook-flood ${String(FLOOD_PAIRS)} ${String(FLOOD_BODY_BYTES)}`,
        );
        await page.keyboard.press("Enter");
        const flooded = `flooded:${String(FLOOD_PAIRS)}`;
        const startedAt = Date.now();
        const latencies = await echoLatencies(page, probed, KEYSTROKES);
        const measuredMs = Date.now() - startedAt;

        await expect(terminalScreen(page)).not.toContainText(flooded, {
          timeout: 1,
        });
        await expect(terminalScreen(page)).toContainText(flooded, {
          timeout: FLOOD_TIMEOUT_MS,
        });
        process.stdout.write(
          `echo under a hook flood: p99 ${String(percentile99(latencies))} ms, ${String(KEYSTROKES)} keys in ${String(measuredMs)} ms, the flood ended ${String(Date.now() - startedAt)} ms after the first key\n`,
        );
        recordPerfFigure({
          name: "Terminal echo under a hook flood and heavy SQL (p99)",
          value: percentile99(latencies),
        });
        expect(latencies).toHaveLength(KEYSTROKES);
        expect(percentile99(latencies)).toBeGreaterThan(0);
        expect(percentile99(latencies)).toBeLessThan(Number.POSITIVE_INFINITY);
      },
      { env: { VERDIKT_TEST_AGENTS: JSON.stringify([HEAVY_SQL]) } },
    );
  },
);
