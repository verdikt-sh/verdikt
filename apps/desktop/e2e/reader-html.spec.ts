import { expect, type Locator, type Page, test } from "@playwright/test";

import { cleanCreatedTasks, createTask } from "./created-task.js";
import { withApp } from "./launch-app.js";
import { fakeClaude } from "./new-task-screen.js";
import {
  fullPageButton,
  htmlFrame,
  openAddFile,
  reader,
  showView,
  tab,
  taskPanel,
  taskDocumentRow,
  writeTaskDocument,
} from "./reader-screen.js";

const WINDOW = { width: 1440, height: 900 };

const REPORT = [
  "<!doctype html><html><head><title>Rate limits</title><style>",
  "body{margin:0;background:#fff;color:#111;font:16px sans-serif}",
  "@media (prefers-color-scheme: dark){body{background:#101010;color:#eee}}",
  "</style></head><body>",
  "<h1>Rate limits</h1><p id='out'>waiting</p>",
  "<a id='go' href='#end'>Jump to the end</a>",
  "<a id='web' href='https://example.com/'>A web link</a>",
  "<div style='height:3000px'></div><h2 id='end'>The end</h2>",
  "<script>",
  "var seen = [];",
  "function show() { document.getElementById('out').textContent = seen.join(' '); }",
  "try { parent.document; seen.push('parent:read'); } catch (e) { seen.push('parent:blocked'); }",
  "fetch('https://example.com/').then(function () { seen.push('fetch:ok'); }, function () { seen.push('fetch:blocked'); }).then(show);",
  "</script></body></html>",
].join("\n");

test.afterEach(() => {
  cleanCreatedTasks();
});

async function openReport(page: Page, taskFolder: string): Promise<void> {
  writeTaskDocument(taskFolder, "report.html", REPORT);
  await taskDocumentRow(page, "report.html").getByRole("link").click();
}

test("draws an .html report in a frame that reaches neither the network nor the app", async () => {
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await app.firstWindow();
      await page.setViewportSize(WINDOW);
      const { taskFolder } = await createTask(app, page, "Read a report");
      const requests: string[] = [];
      page.context().on("request", (request) => {
        requests.push(request.url());
      });
      await openReport(page, taskFolder);
      const frame = htmlFrame(page, "report.html");

      await expect(
        frame.getByRole("heading", { name: "Rate limits" }),
      ).toBeVisible();
      await expect(frame.locator("#out")).toHaveText(
        "parent:blocked fetch:blocked",
      );
      expect(requests.filter((url) => url.includes("example.com"))).toEqual([]);

      await frame.locator("#go").click();
      await expect
        .poll(() =>
          frame
            .locator("#end")
            .evaluate((end) => Math.round(end.getBoundingClientRect().top)),
        )
        .toBeLessThan(WINDOW.height);
      const before = page.url();
      await frame.locator("#web").click();
      await expect(
        frame.getByRole("heading", { name: "The end" }),
      ).toBeVisible();
      expect(page.url()).toBe(before);
      expect(requests.filter((url) => url.includes("example.com"))).toEqual([]);
    },
    { env: fakeClaude() },
  );
});

test("switches an .html between Rendered and Source, full page, and follows the app's theme", async () => {
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await app.firstWindow();
      await page.setViewportSize(WINDOW);
      const { taskFolder } = await createTask(app, page, "Read a report");
      await openReport(page, taskFolder);
      const frame = htmlFrame(page, "report.html");
      await expect(
        frame.getByRole("heading", { name: "Rate limits" }),
      ).toBeVisible();

      await app.evaluate(({ nativeTheme }) => {
        nativeTheme.themeSource = "dark";
      });
      await expect
        .poll(() =>
          frame
            .locator("body")
            .evaluate((body) => getComputedStyle(body).color),
        )
        .toBe("rgb(238, 238, 238)");
      await app.evaluate(({ nativeTheme }) => {
        nativeTheme.themeSource = "light";
      });
      await expect
        .poll(() =>
          frame
            .locator("body")
            .evaluate((body) => getComputedStyle(body).color),
        )
        .toBe("rgb(17, 17, 17)");

      await showView(page, "Source");
      await expect(reader(page, "report.html, source")).toContainText(
        "<h1>Rate limits</h1>",
      );
      await showView(page, "Rendered");
      await expect(
        frame.getByRole("heading", { name: "Rate limits" }),
      ).toBeVisible();

      await fullPageButton(page).click();
      await expect(
        frame.getByRole("heading", { name: "Rate limits" }),
      ).toBeVisible();
    },
    { env: fakeClaude(), followSystemTheme: true },
  );
});

test("draws the file again when it changes on disk", async () => {
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await app.firstWindow();
      await page.setViewportSize(WINDOW);
      const { taskFolder } = await createTask(app, page, "Read a report");
      await openReport(page, taskFolder);
      const frame = htmlFrame(page, "report.html");
      await expect(
        frame.getByRole("heading", { name: "Rate limits" }),
      ).toBeVisible();

      writeTaskDocument(
        taskFolder,
        "report.html",
        "<!doctype html><h1>Quotas</h1>",
      );

      await expect(
        frame.getByRole("heading", { name: "Quotas" }),
      ).toBeVisible();
    },
    { env: fakeClaude() },
  );
});

const LATE_REPORT = [
  "<!doctype html><html><body style='margin:0'><h1>Late report</h1>",
  "<script>setTimeout(function () {",
  "var tall = document.createElement('div');",
  "tall.style.height = '4000px';",
  "document.body.append(tall);",
  "}, 600);</script></body></html>",
].join("");

async function openNotes(page: Page): Promise<void> {
  const popover = await openAddFile(page);
  await popover
    .getByRole("list", { name: "Artifacts" })
    .getByRole("link", { name: /notes\.md/ })
    .click();
  await expect(reader(page, "notes.md")).toBeVisible();
}

function frameScroll(frame: ReturnType<typeof htmlFrame>): Promise<number> {
  return frame
    .locator("body")
    .evaluate(() => Math.round(document.scrollingElement?.scrollTop ?? -1));
}

async function scrollFrameTo(
  frame: ReturnType<typeof htmlFrame>,
  top: number,
): Promise<void> {
  await frame
    .locator("body")
    .evaluate((_, to) => document.scrollingElement?.scrollTo(0, to), top);
  await expect.poll(() => frameScroll(frame)).toBe(top);
}

async function expectBackAt(
  frame: ReturnType<typeof htmlFrame>,
  top: number,
): Promise<void> {
  await expect
    .poll(async () => Math.abs((await frameScroll(frame)) - top), {
      timeout: 10_000,
    })
    .toBeLessThanOrEqual(3);
}

test("puts a report back where it was after another tab, Source and the full page", async () => {
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await app.firstWindow();
      await page.setViewportSize(WINDOW);
      const { taskFolder } = await createTask(app, page, "Read a report");
      writeTaskDocument(taskFolder, "notes.md", "# Notes\n");
      await openReport(page, taskFolder);
      const frame = htmlFrame(page, "report.html");
      await expect(
        frame.getByRole("heading", { name: "Rate limits" }),
      ).toBeVisible();
      await scrollFrameTo(frame, 1500);
      await page.waitForTimeout(300);

      await openNotes(page);
      await expect(taskPanel(page).locator("iframe")).toHaveCount(0);
      await tab(page, "report.html").click();
      await expect(
        frame.getByRole("heading", { name: "Rate limits" }),
      ).toBeVisible();
      await expectBackAt(frame, 1500);

      await scrollFrameTo(frame, 2000);
      await page.waitForTimeout(300);
      await showView(page, "Source");
      await showView(page, "Rendered");
      await expectBackAt(frame, 2000);

      await fullPageButton(page).click();
      await expect(
        frame.getByRole("heading", { name: "Rate limits" }),
      ).toBeVisible();
      await expectBackAt(frame, 2000);
    },
    { env: fakeClaude() },
  );
});

test("puts a report back where it was when its script builds the page after load", async () => {
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await app.firstWindow();
      await page.setViewportSize(WINDOW);
      const { taskFolder } = await createTask(app, page, "Read a report");
      writeTaskDocument(taskFolder, "notes.md", "# Notes\n");
      writeTaskDocument(taskFolder, "report.html", LATE_REPORT);
      await taskDocumentRow(page, "report.html").getByRole("link").click();
      const frame = htmlFrame(page, "report.html");
      await expect
        .poll(() =>
          frame
            .locator("body")
            .evaluate(() => document.scrollingElement?.scrollHeight ?? 0),
        )
        .toBeGreaterThan(4000);
      await scrollFrameTo(frame, 3000);
      await page.waitForTimeout(300);

      await openNotes(page);
      await tab(page, "report.html").click();

      await expectBackAt(frame, 3000);
    },
    { env: fakeClaude() },
  );
});

const WIDE_REPORT = [
  "<!doctype html><html><body style='margin:0'>",
  "<h1>Wide report</h1><button id='press'>Press</button><p id='said'>idle</p>",
  "<div style='width:2400px;height:1500px;background:#eee'></div>",
  "<script>document.getElementById('press').onclick = function () {",
  "document.getElementById('said').textContent = 'pressed'; };</script>",
  "</body></html>",
].join("");

function zoomLevel(page: Page): Locator {
  return taskPanel(page)
    .getByRole("group", { name: "Zoom" })
    .getByRole("button", { name: /back to 100%/ });
}

function pageOverflow(frame: ReturnType<typeof htmlFrame>): Promise<number> {
  return frame.locator("body").evaluate(() => {
    const scroller = document.scrollingElement ?? document.documentElement;
    return scroller.scrollWidth - scroller.clientWidth;
  });
}

test("zooms an .html page, not the app, and fits a wide page to the panel and the full page", async () => {
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await app.firstWindow();
      await page.setViewportSize(WINDOW);
      const { taskFolder } = await createTask(app, page, "Read a report");
      writeTaskDocument(taskFolder, "wide.html", WIDE_REPORT);
      await taskDocumentRow(page, "wide.html").getByRole("link").click();
      const frame = htmlFrame(page, "wide.html");
      await expect(
        frame.getByRole("heading", { name: "Wide report" }),
      ).toBeVisible();
      await expect(zoomLevel(page)).toHaveText("100%");

      await frame.locator("h1").click();
      await page.keyboard.press("Meta+=");
      await expect(zoomLevel(page)).toHaveText("110%");
      expect(
        await app.evaluate(({ BrowserWindow }) =>
          BrowserWindow.getAllWindows()[0]?.webContents.getZoomFactor(),
        ),
      ).toBe(1);

      await frame.locator("#press").click();
      await expect(frame.locator("#said")).toHaveText("pressed");

      await taskPanel(page)
        .getByRole("button", { name: "Fit to width" })
        .click();
      await expect.poll(() => pageOverflow(frame)).toBeLessThanOrEqual(1);
      await expect(zoomLevel(page)).not.toHaveText("110%");
      const fitted = await zoomLevel(page).textContent();

      await fullPageButton(page).click();
      await expect(
        frame.getByRole("heading", { name: "Wide report" }),
      ).toBeVisible();
      await expect(zoomLevel(page)).toHaveText(fitted ?? "");
      await taskPanel(page)
        .getByRole("button", { name: "Fit to width" })
        .click();
      await expect.poll(() => pageOverflow(frame)).toBeLessThanOrEqual(1);

      await zoomLevel(page).click();
      await expect(zoomLevel(page)).toHaveText("100%");
      await expect.poll(() => pageOverflow(frame)).toBeGreaterThan(100);
    },
    { env: fakeClaude() },
  );
});
