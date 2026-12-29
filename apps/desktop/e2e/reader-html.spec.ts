import { expect, type Page, test } from "@playwright/test";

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
  taskDocumentList,
  taskDocumentRow,
  writeTaskDocument,
} from "./reader-screen.js";
import { showTaskView, taskRow } from "./session-status-screen.js";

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

const SCROLL_BARS_ALWAYS_SHOWN = ["-AppleShowScrollBars", "Always"];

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
    { env: fakeClaude(), args: SCROLL_BARS_ALWAYS_SHOWN },
  );
});

test("puts a report back where it was after another task and a reload", async () => {
  test.setTimeout(120_000);
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await app.firstWindow();
      await page.setViewportSize(WINDOW);
      const { repo } = await createTask(app, page, "First task");
      const { taskFolder } = await createTask(app, page, "Read a report", {
        repo,
      });
      await openReport(page, taskFolder);
      const frame = htmlFrame(page, "report.html");
      await expect(
        frame.getByRole("heading", { name: "Rate limits" }),
      ).toBeVisible();
      await scrollFrameTo(frame, 1500);
      await page.waitForTimeout(600);

      await showTaskView(page, "First task");
      await expect(taskDocumentList(page)).toBeVisible();
      await taskRow(page, "Read a report").click();
      await expect(
        frame.getByRole("heading", { name: "Rate limits" }),
      ).toBeVisible();
      await expectBackAt(frame, 1500);

      await page.reload();
      await expect(
        frame.getByRole("heading", { name: "Rate limits" }),
      ).toBeVisible();
      await expectBackAt(frame, 1500);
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
    { env: fakeClaude(), args: SCROLL_BARS_ALWAYS_SHOWN },
  );
});

const STATEFUL_REPORT = [
  "<!doctype html><html><body style='margin:0'><h1>Mockup</h1>",
  "<label><input id='notes' type='checkbox' checked>Annotations</label>",
  "<div id='list' style='height:200px;overflow:auto'><div style='height:2000px'></div></div>",
  "<p id='resized'>0</p><div style='height:3000px'></div>",
  "<script>window.addEventListener('resize', function () {",
  "var out = document.getElementById('resized');",
  "out.textContent = String(Number(out.textContent) + 1); });</script>",
  "</body></html>",
].join("");

test("shows an .html page as it was left when its tab comes back, and loads it again only when its file changes", async () => {
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await app.firstWindow();
      await page.setViewportSize(WINDOW);
      const { taskFolder } = await createTask(app, page, "Read a mockup");
      writeTaskDocument(taskFolder, "notes.md", "# Notes\n");
      writeTaskDocument(taskFolder, "mockup.html", STATEFUL_REPORT);
      await taskDocumentRow(page, "mockup.html").getByRole("link").click();
      const frame = htmlFrame(page, "mockup.html");
      const annotations = frame.getByLabel("Annotations");
      await annotations.uncheck();
      await frame.locator("#list").evaluate((list) => {
        list.scrollTop = 700;
      });
      await scrollFrameTo(frame, 1200);
      const left = await frame.locator("#resized").textContent();

      await openNotes(page);
      await page.waitForTimeout(1000);
      await tab(page, "mockup.html").click();

      await expect(annotations).not.toBeChecked();
      await expectBackAt(frame, 1200);
      expect(
        await frame.locator("#list").evaluate((list) => list.scrollTop),
      ).toBe(700);
      await expect(frame.locator("#resized")).toHaveText(left ?? "");

      await tab(page, "notes.md").click();
      await expect(reader(page, "notes.md")).toBeVisible();
      writeTaskDocument(
        taskFolder,
        "mockup.html",
        "<!doctype html><h1>V2</h1>",
      );
      await page.waitForTimeout(1000);
      await tab(page, "mockup.html").click();
      const changed = frame.getByRole("heading", { name: "V2" });
      await expect(changed).toBeVisible();

      await changed.evaluate(() => {
        setTimeout(() => {
          location.reload();
        }, 1000);
      });
      await tab(page, "notes.md").click();
      await expect(taskPanel(page).locator("iframe")).toHaveCount(0);
      await tab(page, "mockup.html").click();
      await expect(changed).toBeVisible();
    },
    { env: fakeClaude(), args: SCROLL_BARS_ALWAYS_SHOWN },
  );
});

const WIDE_REPORT = [
  "<!doctype html><html><body style='margin:0'>",
  "<h1>Wide report</h1><button id='press' style='width:400px;height:300px'>Press</button><p id='said'>idle</p>",
  "<div style='width:2400px;height:1500px;background:#eee'></div>",
  "<script>document.getElementById('press').onclick = function () {",
  "document.getElementById('said').textContent = 'pressed'; };</script>",
  "</body></html>",
].join("");

function frameZoom(page: Page, name: string): Promise<number[]> {
  return page
    .locator(`iframe[title="${name}"]`)
    .evaluate((frame: HTMLElement) =>
      ["--page-zoom", "--page-x", "--page-y"].map((property) =>
        Number.parseFloat(frame.style.getPropertyValue(property)),
      ),
    );
}

test("pinches an .html page around the fingers, not the app, and scrolls the zoomed page", async () => {
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await app.firstWindow();
      await page.setViewportSize(WINDOW);
      const { taskFolder } = await createTask(app, page, "Read a report");
      writeTaskDocument(taskFolder, "wide.html", WIDE_REPORT);
      await taskDocumentRow(page, "wide.html").getByRole("link").click();
      const frame = htmlFrame(page, "wide.html");
      const heading = frame.getByRole("heading", { name: "Wide report" });
      await expect(heading).toBeVisible();
      expect(await frameZoom(page, "wide.html")).toEqual([1, 0, 0]);

      const box = await page.locator('iframe[title="wide.html"]').boundingBox();
      if (box === null) throw new Error("the page is not drawn");
      const fingers = { x: box.x + 120, y: box.y + 160 };
      const cdp = await page.context().newCDPSession(page);
      await cdp.send("Input.synthesizePinchGesture", {
        ...fingers,
        scaleFactor: 1.4,
        gestureSourceType: "mouse",
      });
      await expect
        .poll(async () => (await frameZoom(page, "wide.html"))[0])
        .toBeGreaterThan(1.3);
      const [zoom = 1, x = 0, y = 0] = await frameZoom(page, "wide.html");
      expect(box.x + x + 120 * zoom).toBeCloseTo(fingers.x, -1);
      expect(box.y + y + 160 * zoom).toBeCloseTo(fingers.y, -1);
      expect(
        await app.evaluate(({ BrowserWindow }) =>
          BrowserWindow.getAllWindows()[0]?.webContents.getZoomFactor(),
        ),
      ).toBe(1);

      await page.mouse.click(fingers.x, fingers.y);
      await expect(frame.locator("#said")).toHaveText("pressed");

      await page.mouse.move(fingers.x, fingers.y);
      await page.mouse.wheel(0, 2000);
      await expect
        .poll(async () =>
          frame
            .locator("body")
            .evaluate(() => document.documentElement.scrollTop),
        )
        .toBeGreaterThan(0);
      const panned = await frameZoom(page, "wide.html");
      expect(panned[2]).toBeLessThan(y);

      await page.keyboard.down("Meta");
      await page.mouse.wheel(0, 2000);
      await page.keyboard.up("Meta");
      await expect.poll(() => frameZoom(page, "wide.html")).toEqual([1, 0, 0]);

      await fullPageButton(page).click();
      await expect(heading).toBeVisible();
      await page.keyboard.down("Control");
      await page.mouse.move(400, 400);
      await page.mouse.wheel(0, -300);
      await page.keyboard.up("Control");
      await expect
        .poll(async () => (await frameZoom(page, "wide.html"))[0])
        .toBeGreaterThan(1);
    },
    { env: fakeClaude() },
  );
});
