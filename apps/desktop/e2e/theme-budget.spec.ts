import { setTimeout as sleep } from "node:timers/promises";

import {
  type CDPSession,
  type ElectronApplication,
  expect,
  type Page,
  test,
} from "@playwright/test";

import { recordPerfFigure } from "../../../scripts/test-env/perf-figures.mts";
import { withApp } from "./launch-app.js";
import { heading } from "./new-task-screen.js";
import {
  recordRenders,
  startRecordingRenders,
  stopRecordingRenders,
} from "./render-budget.js";

const APP_URL = "verdikt-app://app/";
const SETTLE_MS = 500;

type Work = { styles: number; layouts: number };

type ThemeName = "System" | "Light" | "Dark";

type ThemeSource = "system" | "light" | "dark";

const SOURCES: Record<ThemeName, ThemeSource> = {
  System: "system",
  Light: "light",
  Dark: "dark",
};

type Switch = { from: ThemeName; to: ThemeName };

function holdTheDarkClass(): void {
  const original: unknown = Reflect.get(DOMTokenList.prototype, "toggle");
  const root = document.documentElement.classList;
  Reflect.set(window, "__releaseDarkClass", () => {
    Reflect.set(DOMTokenList.prototype, "toggle", original);
  });
  Reflect.set(
    DOMTokenList.prototype,
    "toggle",
    function toggle(
      this: DOMTokenList,
      token: string,
      force?: boolean,
    ): unknown {
      if (this === root && token === "dark") return this.contains(token);
      return typeof original === "function"
        ? Reflect.apply(original, this, [token, force])
        : null;
    },
  );
}

function themeCards(page: Page) {
  return page.getByRole("radiogroup", { name: "Theme" });
}

async function work(cdp: CDPSession): Promise<Work> {
  const { metrics } = await cdp.send("Performance.getMetrics");
  const read = (name: string): number =>
    metrics.find((metric) => metric.name === name)?.value ?? Number.NaN;
  return { styles: read("RecalcStyleCount"), layouts: read("LayoutCount") };
}

async function workDuring(
  cdp: CDPSession,
  action: () => Promise<void>,
): Promise<Work> {
  const before = await work(cdp);
  await action();
  await sleep(SETTLE_MS);
  const after = await work(cdp);
  return {
    styles: after.styles - before.styles,
    layouts: after.layouts - before.layouts,
  };
}

async function click(
  app: ElectronApplication,
  page: Page,
  name: ThemeName,
): Promise<void> {
  await themeCards(page).getByRole("radio", { name }).click();
  await expect(themeCards(page).getByRole("radio", { name })).toBeChecked();
  await expect
    .poll(() =>
      app.evaluate(({ nativeTheme }) => nativeTheme.themeSource as string),
    )
    .toBe(SOURCES[name]);
}

async function isDark(app: ElectronApplication): Promise<boolean> {
  return app.evaluate(({ nativeTheme }) => nativeTheme.shouldUseDarkColors);
}

async function expectThePageLook(
  app: ElectronApplication,
  page: Page,
): Promise<void> {
  const html = page.locator("html");
  await ((await isDark(app))
    ? expect(html).toHaveClass(/\bdark\b/)
    : expect(html).not.toHaveClass(/\bdark\b/));
}

async function chromiumShare(
  app: ElectronApplication,
  page: Page,
  cdp: CDPSession,
  { from, to }: Switch,
): Promise<Work> {
  await page.evaluate(holdTheDarkClass);
  const share = await workDuring(cdp, () => click(app, page, to));
  await click(app, page, from);
  await page.evaluate(() => {
    (Reflect.get(window, "__releaseDarkClass") as () => void)();
  });
  await expectThePageLook(app, page);
  await sleep(SETTLE_MS);
  return share;
}

async function recordRecalculationsAndNoRenderOutside(
  app: ElectronApplication,
  page: Page,
  cdp: CDPSession,
  move: Switch,
): Promise<void> {
  await click(app, page, move.from);
  await expectThePageLook(app, page);
  await sleep(SETTLE_MS);
  const darkBefore = await isDark(app);
  const chromium = await chromiumShare(app, page, cdp, move);

  await startRecordingRenders(page);
  const switched = await workDuring(cdp, () => click(app, page, move.to));
  const renders = await stopRecordingRenders(page, [
    themeCards(page).locator(".."),
  ]);
  await expectThePageLook(app, page);
  const after = await workDuring(cdp, () => Promise.resolve());

  const recalculations = switched.styles - chromium.styles;
  recordPerfFigure({
    name: `Theme switch to ${move.to}: style recalculations above Chromium's (one click)`,
    unit: "recalculations",
    value: recalculations,
  });
  recordPerfFigure({
    name: `Theme switch to ${move.to}: layouts above Chromium's (one click)`,
    unit: "layouts",
    value: switched.layouts - chromium.layouts,
  });

  expect(await isDark(app)).not.toBe(darkBefore);
  expect(Number.isFinite(recalculations)).toBe(true);
  expect(after).toEqual({ styles: 0, layouts: 0 });
  expect(renders.count).toBeGreaterThan(0);
  expect(renders.outside).toEqual([]);
}

test("a click on a theme card records the style recalculations it costs the app above Chromium's own, and renders nothing outside the Appearance page", async () => {
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      await app.context().addInitScript(recordRenders);
      const page = await app.firstWindow();
      await expect(heading(page)).toBeVisible();
      const systemIsDark = await isDark(app);
      await page.goto(`${APP_URL}settings/appearance`);
      await expect(themeCards(page)).toBeVisible();
      const cdp = await page.context().newCDPSession(page);
      await cdp.send("Performance.enable");

      await recordRecalculationsAndNoRenderOutside(app, page, cdp, {
        from: "Light",
        to: "Dark",
      });
      await recordRecalculationsAndNoRenderOutside(app, page, cdp, {
        from: "Dark",
        to: "Light",
      });
      await recordRecalculationsAndNoRenderOutside(app, page, cdp, {
        from: systemIsDark ? "Light" : "Dark",
        to: "System",
      });
    },
    { followSystemTheme: true },
  );
});
