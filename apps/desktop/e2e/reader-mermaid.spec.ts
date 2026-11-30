import { basename } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";

import {
  type ElectronApplication,
  expect,
  type Locator,
  type Page,
  test,
} from "@playwright/test";

import { cleanCreatedTasks, createTask } from "./created-task.js";
import { withApp } from "./launch-app.js";
import { longTasksOf, recordLongTasks } from "./long-tasks.js";
import { fakeClaude, scanBothThemes } from "./new-task-screen.js";
import {
  fullPageButton,
  reader,
  tab,
  taskDocumentRow,
  writeTaskDocument,
} from "./reader-screen.js";
import { rest, windowCountingCallbacks } from "./rest-budget.js";

const WINDOW = { width: 1440, height: 900 };
const OVERSCAN = 8;
const SMALLEST_BLOCK = 24;
const VIOLATIONS = "__securityViolations";

const FLOWCHART = [
  "flowchart LR",
  "  A[Request] --> B[Auth]",
  "  B --> C{Rate limiter}",
  "  C -- under the limit --> D[Handler]",
  "  C -- over the limit --> E[429 Too Many Requests]",
  "  C <--> R[(Redis)]",
].join("\n");

const SEQUENCE = [
  "sequenceDiagram",
  "  participant Client",
  "  participant API",
  "  participant Redis",
  "  Client->>API: GET /v1/customers",
  "  API->>Redis: INCR rl:tok_42",
  "  Redis-->>API: 101",
  "  API-->>Client: 429, Retry-After: 17",
].join("\n");

const JOURNEY = [
  "journey",
  "  title A working day",
  "  section Go to work",
  "    Make tea: 5: Me",
  "  section Go home",
  "    Sit down: 5: Me",
].join("\n");

const IMAGE_SHAPE = [
  "flowchart TD",
  "  A --> B",
  '  B@{ img: "https://example.com/logo.png", label: "Logo" }',
].join("\n");

const STYLE_URL = [
  "stateDiagram-v2",
  "  classDef shady fill:url(https://example.com/shade.png)",
  "  [*] --> Waiting",
  "  class Waiting shady",
].join("\n");

const BROKEN = [
  "flowchart LR",
  "  %% The rate limiter",
  "  A[Request] --> B[Auth]",
  "  B --> C{Rate limiter}",
  "  C --> D[Handler]]",
  "  C --> E[429 Too Many Requests]",
].join("\n");

test.afterEach(() => {
  cleanCreatedTasks();
});

function fence(source: string): string {
  return `\`\`\`mermaid\n${source}\n\`\`\``;
}

function documentWith(title: string, sources: readonly string[]): string {
  return [
    `# ${title}`,
    "",
    ...sources.flatMap((source, index) => [
      `Part ${index + 1} says what the next diagram shows.`,
      "",
      fence(source),
      "",
    ]),
  ].join("\n");
}

function distinctFlowchart(index: number): string {
  return `flowchart LR\n  A${index}[Step ${index}] --> B${index}[Next ${index}]\n  B${index} --> C${index}[Done ${index}]`;
}

function diagram(scope: Locator, number: number): Locator {
  return scope.getByRole("img", { name: `Diagram ${number}`, exact: true });
}

function boxes(scope: Locator): Locator {
  return scope.locator("[data-diagram]");
}

async function openTabs(
  page: Page,
  { taskFolder, names }: { taskFolder: string; names: readonly string[] },
): Promise<void> {
  const folder = `.verdikt/tasks/${basename(taskFolder)}`;
  await page.evaluate(
    (paths) => {
      const url = new URL(location.href);
      url.searchParams.set("tabs", JSON.stringify(paths));
      history.replaceState(history.state, "", url);
    },
    names.map((name) => `${folder}/${name}`),
  );
  await page.reload();
}

async function showTab(page: Page, name: string): Promise<Locator> {
  await tab(page, name).click();
  const document = reader(page, name);
  await expect(document).toBeVisible();
  return document;
}

function recordViolations(): void {
  const seen: string[] = [];
  Reflect.set(window, "__securityViolations", seen);
  document.addEventListener("securitypolicyviolation", (event) => {
    seen.push(`${event.violatedDirective} ${event.blockedURI}`);
  });
}

async function violations(page: Page): Promise<string[]> {
  return page.evaluate(
    (key) => [...((Reflect.get(window, key) as string[] | undefined) ?? [])],
    VIOLATIONS,
  );
}

async function forgetViolations(page: Page): Promise<void> {
  await page.evaluate((key) => {
    (Reflect.get(window, key) as string[]).length = 0;
  }, VIOLATIONS);
}

function searchOf(page: Page): Record<string, string> {
  return Object.fromEntries(new URL(page.url()).searchParams);
}

function overlayOf(page: Page): Locator {
  return page.getByRole("dialog", { name: "Diagram 1 zoom.md" });
}

function zoomLevel(overlay: Locator): Locator {
  return overlay.locator("[data-zoom-level]");
}

function layerOf(overlay: Locator): Locator {
  return overlay.locator("[data-diagram-layer]");
}

async function transformOf(overlay: Locator): Promise<string> {
  return layerOf(overlay).evaluate((layer) => layer.style.transform);
}

async function openZoomed(
  app: ElectronApplication,
  page: Page,
): Promise<{
  document: Locator;
  overlay: Locator;
  search: Record<string, string>;
}> {
  const { taskFolder } = await createTask(app, page, "Zoom a diagram");
  writeTaskDocument(
    taskFolder,
    "zoom.md",
    documentWith("Zoom", [FLOWCHART, SEQUENCE]),
  );
  await taskDocumentRow(page, "zoom.md").getByRole("link").click();
  await fullPageButton(page).click();
  const document = reader(page, "zoom.md");
  const drawn = diagram(document, 1);
  await expect(drawn.locator("svg")).toBeVisible();
  const search = searchOf(page);
  await boxes(document)
    .nth(0)
    .locator('[data-variant="cover"]')
    .click({ position: { x: 200, y: 120 } });
  const overlay = overlayOf(page);
  await expect(overlay).toBeVisible();
  await expect(zoomLevel(overlay)).toHaveText(/^\d+%$/);
  return { document, overlay, search };
}

async function firstWindow(app: ElectronApplication): Promise<Page> {
  const page = await app.firstWindow();
  await page.setViewportSize(WINDOW);
  return page;
}

async function firstWindowCountingCallbacks(
  app: ElectronApplication,
): Promise<Page> {
  const page = await windowCountingCallbacks(app);
  await page.setViewportSize(WINDOW);
  return page;
}

test("draws a flowchart and a sequence full page, with nothing of mermaid left over, in both themes", async () => {
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await firstWindow(app);
      const { taskFolder } = await createTask(app, page, "Draw diagrams");
      writeTaskDocument(
        taskFolder,
        "design.md",
        documentWith("Design", [FLOWCHART, SEQUENCE, JOURNEY]),
      );
      await taskDocumentRow(page, "design.md").getByRole("link").click();
      await fullPageButton(page).click();
      const document = reader(page, "design.md");

      for (const number of [1, 2]) {
        const drawn = diagram(document, number);
        await drawn.scrollIntoViewIfNeeded();
        await expect(drawn.locator("svg")).toBeVisible();
      }
      const journey = diagram(document, 3);
      await journey.scrollIntoViewIfNeeded();
      await expect(
        journey.locator("text", { hasText: "Go to work" }),
      ).toHaveCount(1);
      await expect(journey.locator("text", { hasText: "Go home" })).toHaveCount(
        1,
      );

      await expect(
        page.locator("svg foreignObject, svg a, svg image, svg use"),
      ).toHaveCount(0);
      await expect(page.locator('body > [id^="dvkd"]')).toHaveCount(0);
      await expect(page.locator("[data-diagram-host]")).toBeEmpty();
      await diagram(document, 1).scrollIntoViewIfNeeded();
      await scanBothThemes(page);
    },
    { env: fakeClaude() },
  );
});

test("draws a diagram again in the dark theme, never leaving its place empty", async () => {
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await firstWindow(app);
      const { taskFolder } = await createTask(app, page, "Switch the theme");
      writeTaskDocument(
        taskFolder,
        "flow.md",
        documentWith("Flow", [FLOWCHART]),
      );
      await taskDocumentRow(page, "flow.md").getByRole("link").click();
      const drawn = diagram(reader(page, "flow.md"), 1);
      await expect(drawn.locator("svg")).toBeVisible();
      const light = await drawn.locator("svg").getAttribute("id");

      const watched = page.evaluate(
        (before) =>
          new Promise<{ emptyFrames: number; after: string | null }>(
            (resolve) => {
              let emptyFrames = 0;
              const started = performance.now();
              const frame = (): void => {
                const svg = document.querySelector(
                  '[role="img"][aria-label="Diagram 1"] svg',
                );
                if (svg === null) emptyFrames += 1;
                if (
                  (svg !== null && svg.id !== before) ||
                  performance.now() - started > 10_000
                ) {
                  resolve({ emptyFrames, after: svg?.id ?? null });
                  return;
                }
                requestAnimationFrame(frame);
              };
              requestAnimationFrame(frame);
            },
          ),
        light,
      );
      await page.emulateMedia({ colorScheme: "dark" });
      const { emptyFrames, after } = await watched;

      expect(emptyFrames).toBe(0);
      expect(after).not.toBeNull();
      expect(after).not.toBe(light);
      await page.emulateMedia({ colorScheme: "light" });
    },
    { env: fakeClaude() },
  );
});

test("never draws a diagram that loads a URL, and the page asks nothing outside", async () => {
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      await app.context().addInitScript(recordViolations);
      const page = await firstWindow(app);
      const outside: string[] = [];
      page.on("request", (request) => {
        if (!request.url().startsWith("verdikt-app:")) {
          outside.push(request.url());
        }
      });
      const { taskFolder } = await createTask(app, page, "Load nothing");
      writeTaskDocument(taskFolder, "notes.md", "# Notes\n\nNo diagram.\n");
      writeTaskDocument(
        taskFolder,
        "unsafe.md",
        documentWith("Unsafe", [FLOWCHART, IMAGE_SHAPE, STYLE_URL]),
      );
      await openTabs(page, { taskFolder, names: ["notes.md", "unsafe.md"] });
      await showTab(page, "notes.md");
      await forgetViolations(page);
      outside.length = 0;

      const document = await showTab(page, "unsafe.md");
      await expect(diagram(document, 1).locator("svg")).toBeVisible();
      const refused = document.locator('[data-diagram="invalid"]');
      await refused.last().scrollIntoViewIfNeeded();
      await expect(refused).toHaveCount(2);
      for (const [index, line] of [
        [0, 3],
        [1, 2],
      ] as const) {
        await expect(refused.nth(index).getByRole("alert")).toHaveText(
          `This diagram could not be drawn. Line ${line}: A diagram cannot load anything from a URL.`,
        );
      }
      await expect(document.getByRole("img")).toHaveCount(1);
      await sleep(1000);

      expect(outside).toEqual([]);
      expect(await violations(page)).toEqual([]);
    },
    { env: fakeClaude() },
  );
});

test("shows the faulty line of a diagram mermaid refuses, with nothing of mermaid's error in the page", async () => {
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await firstWindow(app);
      const { taskFolder } = await createTask(app, page, "Break a diagram");
      writeTaskDocument(
        taskFolder,
        "broken.md",
        documentWith("Broken", [FLOWCHART, BROKEN]),
      );
      await taskDocumentRow(page, "broken.md").getByRole("link").click();
      await fullPageButton(page).click();
      const document = reader(page, "broken.md");
      await expect(diagram(document, 1).locator("svg")).toBeVisible();

      const invalid = document.locator('[data-diagram="invalid"]');
      await invalid.scrollIntoViewIfNeeded();
      await expect(invalid.getByRole("alert")).toHaveText(
        "This diagram could not be drawn. Line 5: Unexpected ]].",
      );
      await expect(invalid.getByRole("alert").locator("code")).toHaveText("]]");
      const lines = invalid.locator("[data-diagram-line]");
      await expect(lines).toHaveCount(6);
      await expect(lines.nth(4)).toHaveAttribute("data-bad", "");
      await expect(lines.nth(4).locator("[data-diagram-gutter]")).toHaveText(
        "5",
      );
      await expect(lines.nth(4)).toHaveText(/C --> D\[Handler\]\]$/);
      await expect(invalid.locator("[data-bad]")).toHaveCount(1);
      await expect(invalid.getByRole("button")).toHaveCount(0);
      await expect(invalid.locator("svg:not([aria-hidden])")).toHaveCount(0);
      await expect(page.locator('[id^="dvkd"]')).toHaveCount(0);
      await expect(page.locator("[data-diagram-host]")).toBeEmpty();
      await expect(document.getByRole("img")).toHaveCount(1);
    },
    { env: fakeClaude() },
  );
});

test("turns one diagram to its source and leaves the next one drawn, in both themes", async () => {
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await firstWindow(app);
      const { taskFolder } = await createTask(app, page, "Read the source");
      writeTaskDocument(
        taskFolder,
        "faces.md",
        documentWith("Faces", [FLOWCHART, SEQUENCE, BROKEN]),
      );
      await taskDocumentRow(page, "faces.md").getByRole("link").click();
      await fullPageButton(page).click();
      const document = reader(page, "faces.md");
      for (const number of [1, 2]) {
        const drawn = diagram(document, number);
        await drawn.scrollIntoViewIfNeeded();
        await expect(drawn.locator("svg")).toBeVisible();
      }
      const [first, second] = [boxes(document).nth(0), boxes(document).nth(1)];
      await first.scrollIntoViewIfNeeded();

      const source = first.getByRole("button", { name: "Source" });
      await expect(source).toHaveAttribute("aria-pressed", "false");
      await source.click();

      await expect(source).toHaveAttribute("aria-pressed", "true");
      await expect(first).toHaveAttribute("data-diagram", "source");
      await expect(first.getByRole("img")).toHaveCount(0);
      await expect(first.locator("[data-diagram-line]")).toHaveCount(6);
      await expect(first.locator("[data-bad]")).toHaveCount(0);
      await expect(second).toHaveAttribute("data-diagram", "drawn");
      await expect(
        second.getByRole("button", { name: "Source" }),
      ).toHaveAttribute("aria-pressed", "false");
      await expect(diagram(document, 2).locator("svg")).toBeVisible();
      await expect(boxes(document).nth(2)).toHaveAttribute(
        "data-diagram",
        "invalid",
      );
      await scanBothThemes(page);

      await source.click();
      await expect(first).toHaveAttribute("data-diagram", "drawn");
      await expect(diagram(document, 1).locator("svg")).toBeVisible();
    },
    { env: fakeClaude() },
  );
});

test("a fast scroll through 40 diagrams mounts only what it shows, draws none on the way, then rests, its long tasks recorded", async () => {
  test.setTimeout(120_000);
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await firstWindowCountingCallbacks(app);
      const { taskFolder } = await createTask(app, page, "Scroll diagrams");
      writeTaskDocument(taskFolder, "one.md", documentWith("One", [SEQUENCE]));
      writeTaskDocument(
        taskFolder,
        "many.md",
        documentWith(
          "Many",
          Array.from({ length: 40 }, (_, index) => distinctFlowchart(index)),
        ),
      );
      await openTabs(page, { taskFolder, names: ["one.md", "many.md"] });
      const one = await showTab(page, "one.md");
      await expect(diagram(one, 1).locator("svg")).toBeVisible();

      const document = await showTab(page, "many.md");
      await expect(diagram(document, 1).locator("svg")).toBeVisible();
      await expect(document.locator('[data-diagram="waiting"]')).toHaveCount(0);
      const height = await document.evaluate((element) => element.clientHeight);
      const bound = Math.ceil(height / SMALLEST_BLOCK) + 2 * OVERSCAN;

      const scrolled = await document.evaluate(
        (element) =>
          new Promise<{ longTasks: number[]; mounted: number; drawn: number }>(
            (resolve) => {
              const entries: PerformanceEntry[] = [];
              const drawnBefore = new Set(
                [...element.querySelectorAll('[data-diagram="drawn"]')].map(
                  (figure) =>
                    figure.querySelector("[data-diagram-svg] > svg")?.id ?? "",
                ),
              );
              let mounted = 0;
              let drawn = 0;
              const observer = new PerformanceObserver((list) => {
                entries.push(...list.getEntries());
              });
              observer.observe({ type: "longtask" });
              const step = element.clientHeight * 3;
              const scroll = (): void => {
                element.scrollTop += step;
                mounted = Math.max(
                  mounted,
                  element.querySelectorAll("[data-index]").length,
                );
                drawn += [
                  ...element.querySelectorAll(
                    '[data-diagram="drawn"] [data-diagram-svg] > svg',
                  ),
                ].filter((svg) => !drawnBefore.has(svg.id)).length;
                if (
                  element.scrollTop + element.clientHeight <
                  element.scrollHeight
                ) {
                  requestAnimationFrame(scroll);
                  return;
                }
                observer.disconnect();
                resolve({
                  longTasks: entries.map((entry) => entry.duration),
                  mounted,
                  drawn,
                });
              };
              requestAnimationFrame(scroll);
            },
          ),
      );

      recordLongTasks(
        "Reader: fast scroll through 40 diagrams",
        longTasksOf(scrolled.longTasks),
      );
      expect(scrolled.mounted).toBeGreaterThan(0);
      expect(scrolled.mounted).toBeLessThanOrEqual(bound);
      expect(scrolled.drawn).toBe(0);

      await expect(diagram(document, 40).locator("svg")).toBeVisible();
      await page.mouse.move(0, 0);
      await sleep(1000);
      expect(await rest(page)).toEqual({
        callbacks: 0,
        animations: 0,
        glyphAnimations: 0,
      });
    },
    { env: fakeClaude() },
  );
});

test("opens a diagram large, zooms, moves, fits, and closes on Esc without leaving the full page", async () => {
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await firstWindow(app);
      const { document, overlay } = await openZoomed(app, page);
      const opening = await zoomLevel(overlay).textContent();
      const fitted = await transformOf(overlay);
      const title = overlay.getByRole("heading", { name: "Diagram 1 zoom.md" });
      await expect(title).toBeVisible();
      await page.waitForFunction(
        () => globalThis.document.getAnimations().length === 0,
      );
      const titleGap = await title.evaluate((heading) => {
        const [label, file] = [...heading.children].map((part) =>
          part.getBoundingClientRect(),
        );
        return file === undefined || label === undefined
          ? null
          : file.left - label.right;
      });
      expect(titleGap).toBeCloseTo(8, 1);

      await page.keyboard.press("+");
      await expect(zoomLevel(overlay)).not.toHaveText(opening ?? "");
      await page.keyboard.press("0");
      await expect(zoomLevel(overlay)).toHaveText(opening ?? "");

      const canvas = overlay.locator("[data-diagram-canvas]");
      const box = await canvas.boundingBox();
      if (box === null) throw new Error("The canvas has no box.");
      const centre = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
      await page.mouse.move(centre.x, centre.y);
      await page.mouse.wheel(0, -100);
      await expect(zoomLevel(overlay)).not.toHaveText(opening ?? "");
      await page.keyboard.press("0");
      await expect(zoomLevel(overlay)).toHaveText(opening ?? "");

      await page.keyboard.down("Control");
      await page.mouse.wheel(0, -10);
      await page.keyboard.up("Control");
      await expect(zoomLevel(overlay)).not.toHaveText(opening ?? "");
      expect(
        await app.evaluate(({ BrowserWindow }) =>
          BrowserWindow.getAllWindows().map((window) =>
            window.webContents.getZoomFactor(),
          ),
        ),
      ).toEqual([1]);
      await page.keyboard.press("0");

      await page.mouse.move(centre.x, centre.y);
      await page.mouse.down();
      await page.mouse.move(centre.x + 120, centre.y + 60, { steps: 4 });
      await page.mouse.up();
      await expect.poll(() => transformOf(overlay)).not.toBe(fitted);
      await canvas.dblclick();
      await expect.poll(() => transformOf(overlay)).toBe(fitted);
      await expect(zoomLevel(overlay)).toHaveText(opening ?? "");

      await page.keyboard.press("ArrowLeft");
      await expect.poll(() => transformOf(overlay)).not.toBe(fitted);
      await page.keyboard.press("0");
      await expect.poll(() => transformOf(overlay)).toBe(fitted);

      await page.keyboard.press("Escape");
      await expect(overlay).toHaveCount(0);
      expect(searchOf(page)).toMatchObject({ full: "true" });
      await expect(document).toBeVisible();
      await expect(
        boxes(document)
          .nth(0)
          .getByRole("button", { name: "Open the diagram" }),
      ).toBeFocused();

      await page.keyboard.press("Escape");
      await expect.poll(() => searchOf(page)).not.toHaveProperty("full");
    },
    { env: fakeClaude() },
  );
});

test("the source face of the overlay leaves nothing to zoom and turns the block too, in both themes", async () => {
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await firstWindow(app);
      const { document, overlay } = await openZoomed(app, page);
      await scanBothThemes(page);

      await overlay.getByRole("button", { name: "Source" }).click();

      await expect(
        overlay.getByRole("button", { name: "Source" }),
      ).toHaveAttribute("aria-pressed", "true");
      for (const name of ["Zoom out", "Zoom in", "Fit"]) {
        await expect(overlay.getByRole("button", { name })).toBeDisabled();
      }
      await expect(zoomLevel(overlay)).toHaveText("");
      await expect(overlay.locator("[data-diagram-line]")).toHaveCount(6);
      await expect(overlay.getByRole("img")).toHaveCount(0);
      await scanBothThemes(page);

      await page.keyboard.press("Escape");
      await expect(overlay).toHaveCount(0);
      await expect(boxes(document).nth(0)).toHaveAttribute(
        "data-diagram",
        "source",
      );
    },
    { env: fakeClaude() },
  );
});

test("keeps the overlay out of the URL, and rests once it is closed", async () => {
  await withApp(
    test.info().outputPath("user-data"),
    async (app) => {
      const page = await firstWindowCountingCallbacks(app);
      const { overlay, search } = await openZoomed(app, page);
      expect(searchOf(page)).toEqual(search);

      await page.keyboard.press("+");
      await page.keyboard.press("ArrowLeft");
      await overlay.getByRole("button", { name: "Source" }).click();
      expect(searchOf(page)).toEqual(search);

      await overlay.getByRole("button", { name: "Source" }).click();
      await page.keyboard.press("Escape");
      await expect(overlay).toHaveCount(0);
      expect(searchOf(page)).toEqual(search);
      await page.mouse.move(0, 0);
      await sleep(1000);
      expect(await rest(page)).toEqual({
        callbacks: 0,
        animations: 0,
        glyphAnimations: 0,
      });
    },
    { env: fakeClaude() },
  );
});
