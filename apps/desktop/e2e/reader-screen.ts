import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

import {
  type ElectronApplication,
  expect,
  type FrameLocator,
  type Locator,
  type Page,
} from "@playwright/test";

import {
  expectTerminalText,
  focusTerminal,
  terminalScreen,
} from "./terminal-screen.js";

const WIDTHS = "__verdiktPanelWidths";

export function taskPanel(page: Page): Locator {
  return page.getByRole("complementary", { name: "Task panel" });
}

export type CopyEntry = "Copy contents" | "Copy path" | "Copy link";

export function copyControl(page: Page, entry: CopyEntry): Locator {
  return taskPanel(page).getByRole("button", {
    name: entry === "Copy path" ? /^Copy path /u : entry,
    exact: entry !== "Copy path",
  });
}

export async function copiedFromHeader(
  app: ElectronApplication,
  page: Page,
  entry: CopyEntry,
): Promise<string> {
  await app.evaluate(({ clipboard }) => {
    clipboard.clear();
  });
  await copyControl(page, entry).click();
  await expect(
    copyControl(page, entry).locator("svg.lucide-check"),
  ).toBeVisible();
  await expect
    .poll(() => app.evaluate(({ clipboard }) => clipboard.readText()))
    .not.toBe("");
  return await app.evaluate(({ clipboard }) => clipboard.readText());
}

export function taskDocumentList(page: Page): Locator {
  return taskPanel(page).getByRole("list", { name: "Artifacts" });
}

export function taskDocumentRow(page: Page, name: string): Locator {
  return taskDocumentList(page).getByRole("listitem").filter({ hasText: name });
}

export function openFiles(page: Page): Locator {
  return taskPanel(page).getByRole("tablist", { name: "Open files" });
}

export function tab(page: Page, name: string): Locator {
  return openFiles(page).getByRole("tab", { name, exact: true });
}

export function fullPageButton(page: Page): Locator {
  return taskPanel(page).getByRole("button", { name: "Full page" });
}

export function reader(page: Page, name: string): Locator {
  return taskPanel(page).getByRole("document", { name, exact: true });
}

export function documentHeader(page: Page): Locator {
  return taskPanel(page).locator('[data-slot="reader-header"]');
}

export function drawnReader(page: Page, name: string): Locator {
  return taskPanel(page).getByRole("region", { name, exact: true });
}

export function htmlFrame(page: Page, name: string): FrameLocator {
  return taskPanel(page).frameLocator(`iframe[title="${name}"]`);
}

export async function showView(
  page: Page,
  view: "Rendered" | "Source",
): Promise<void> {
  const wide = taskPanel(page)
    .getByRole("group", { name: "View" })
    .getByRole("button", { name: view });
  if (await wide.isVisible()) {
    await wide.click();
    return;
  }
  await taskPanel(page).getByRole("button", { name: "Source" }).click();
}

function rightPanelWidth(page: Page): Promise<number> {
  return page.evaluate(() =>
    Math.round(
      document.getElementById("right-panel")?.getBoundingClientRect().width ??
        -1,
    ),
  );
}

export async function expectRightPanelWidth(
  page: Page,
  width: number,
): Promise<void> {
  await expect.poll(() => rightPanelWidth(page)).toBe(width);
}

export function writeTaskDocument(
  folder: string,
  name: string,
  text: string,
): string {
  writeFileSync(join(folder, name), text);
  return name;
}

export async function backToClaude(
  page: Page,
  { taskId, sessionId }: { taskId: string; sessionId: string },
): Promise<void> {
  await page.goBack();
  await expect(page).toHaveURL(
    new RegExp(`/tasks/${taskId}/sessions/${sessionId}$`, "u"),
  );
}

async function postedWrites(page: Page): Promise<number> {
  const text = (await terminalScreen(page).textContent()) ?? "";
  return text.split("hooked:PostToolUse:200").length - 1;
}

async function typeToAgent(page: Page, command: string): Promise<void> {
  await expectTerminalText(page, "fake claude");
  await focusTerminal(page);
  await page.keyboard.type(command);
  await page.keyboard.press("Enter");
}

export async function agentWrites(page: Page, path: string): Promise<void> {
  await typeToAgent(page, `write ${path}`);
  await expect(terminalScreen(page)).toContainText(`written:${path}`);
}

export async function agentToolWrites(page: Page, path: string): Promise<void> {
  const before = await postedWrites(page);
  await typeToAgent(page, `tool-write ${path}`);
  await expect(terminalScreen(page)).toContainText(`written:${path}`);
  await expect.poll(() => postedWrites(page)).toBeGreaterThan(before);
}

export async function recordPanelWidths(page: Page): Promise<void> {
  await page.evaluate((record) => {
    const widths: number[] = [];
    Reflect.set(window, record, widths);
    const panel = document.getElementById("right-panel");
    const frame = (): void => {
      if (!Reflect.has(window, record)) return;
      widths.push(Math.round(panel?.getBoundingClientRect().width ?? -1));
      requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  }, WIDTHS);
}

export async function recordedPanelWidths(page: Page): Promise<number[]> {
  const widths = await page.evaluate((record) => {
    const seen = Reflect.get(window, record) as number[];
    Reflect.deleteProperty(window, record);
    return seen;
  }, WIDTHS);
  return widths.filter((width, index) => widths[index - 1] !== width);
}

export async function emptyFramesShowing(
  page: Page,
  name: string,
): Promise<number> {
  return page.evaluate(
    (shown) =>
      new Promise<number>((resolve) => {
        const FRAMES = 60;
        const tabs = [...document.querySelectorAll('[role="tab"]')];
        const target = tabs.find((element) => element.textContent === shown);
        if (!(target instanceof HTMLElement)) {
          resolve(-1);
          return;
        }
        let left = FRAMES;
        let empty = 0;
        const frame = (): void => {
          const selected = target.getAttribute("aria-selected") === "true";
          const shownReader = document.querySelector(
            `[role="document"][aria-label="${shown}"]`,
          );
          const filled =
            shownReader instanceof HTMLElement &&
            shownReader.offsetParent !== null &&
            shownReader.querySelector("[data-index]") !== null;
          if (selected && !filled) empty += 1;
          left -= 1;
          if (left === 0) {
            resolve(empty);
            return;
          }
          requestAnimationFrame(frame);
        };
        target.click();
        requestAnimationFrame(frame);
      }),
    name,
  );
}

export async function reloadWithTab(page: Page, path: string): Promise<void> {
  await page.evaluate((added) => {
    const url = new URL(location.href);
    const tabs: unknown = JSON.parse(url.searchParams.get("tabs") ?? "[]");
    const open = Array.isArray(tabs) ? tabs : [];
    url.searchParams.set("tabs", JSON.stringify([...open, added]));
    history.replaceState(history.state, "", url);
  }, path);
  await page.reload();
}

export function searchFiles(scope: Page | Locator): Locator {
  return scope.getByRole("combobox", { name: "Search files" });
}

export function foundFiles(scope: Page | Locator): Locator {
  return scope.getByRole("listbox", { name: "Files" });
}

export async function openAddFile(page: Page): Promise<Locator> {
  await taskPanel(page).getByRole("button", { name: "Open a file" }).click();
  const popover = page.getByRole("dialog", { name: "Files of the task" });
  await expect(searchFiles(popover)).toBeFocused();
  return popover;
}

export function writeWorktreeFile(
  worktree: string,
  path: string,
  content: string | Uint8Array,
): string {
  const target = join(worktree, path);
  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(target, content);
  return path;
}

type Point = { x: number; y: number };

export type HighlightedPassage = { text: string; block: string };

export async function selectPassage(
  page: Page,
  { scope, from, to }: { scope: Locator; from: string; to: string },
): Promise<void> {
  const ends = await scope.evaluate(
    (element, [first, last]) => {
      const nodes: Text[] = [];
      const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
      for (
        let node = walker.nextNode();
        node !== null;
        node = walker.nextNode()
      ) {
        if (node instanceof Text) nodes.push(node);
      }
      const text = nodes.map(({ data }) => data).join("");
      const start = text.indexOf(first);
      const end = text.indexOf(last, start) + last.length;
      const charAt = (offset: number): DOMRect | null => {
        let left = offset;
        for (const node of nodes) {
          if (left < node.length) {
            const range = document.createRange();
            range.setStart(node, left);
            range.setEnd(node, left + 1);
            return range.getBoundingClientRect();
          }
          left -= node.length;
        }
        return null;
      };
      const head = start === -1 ? null : charAt(start);
      const tail = end < last.length ? null : charAt(end - 1);
      if (head === null || tail === null) return null;
      return {
        start: { x: head.left + 1, y: head.top + head.height / 2 },
        end: { x: tail.right - 1, y: tail.top + tail.height / 2 },
      };
    },
    [from, to] as const,
  );
  if (ends === null) throw new Error(`no passage from "${from}" to "${to}"`);
  const { start, end }: { start: Point; end: Point } = ends;
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(end.x, end.y, { steps: 8 });
  await page.mouse.up();
}

function bubbleAction(page: Page, name: string): Locator {
  return page
    .locator('[data-slot="selection-bubble"]')
    .getByRole("button", { name });
}

export function selectionBubble(page: Page): Locator {
  return bubbleAction(page, "Comment");
}

export function approveBubble(page: Page): Locator {
  return bubbleAction(page, "Approve");
}

export function commentComposer(page: Page): Locator {
  return taskPanel(page).getByRole("group", { name: "New comment" });
}

export function commentThread(page: Page, quote: string): Locator {
  return taskPanel(page).getByRole("article", {
    name: `Comment thread on "${quote}"`,
  });
}

export function highlightedPassages(page: Page): Promise<HighlightedPassage[]> {
  return page.evaluate(() =>
    ["reader-comment", "reader-comment-active"].flatMap((name) =>
      [...(CSS.highlights.get(name) ?? [])].flatMap((painted) => {
        const range = document.createRange();
        range.setStart(painted.startContainer, painted.startOffset);
        range.setEnd(painted.endContainer, painted.endOffset);
        const start = range.startContainer;
        const element = start instanceof Element ? start : start.parentElement;
        return [
          {
            text: range.toString(),
            block: element?.closest("[data-block]")?.textContent ?? "",
          },
        ];
      }),
    ),
  );
}

export type LineEnd = { right: number; top: number; bottom: number };

export async function textEnd(block: Locator): Promise<LineEnd> {
  const end = await block.evaluate((element) => {
    const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
    let last: Text | null = null;
    for (
      let node = walker.nextNode();
      node !== null;
      node = walker.nextNode()
    ) {
      const outside =
        node.parentElement?.closest("button, [data-comment-host]") === null;
      if (node instanceof Text && node.data.trim() !== "" && outside) {
        last = node;
      }
    }
    if (last === null) return null;
    const length = last.data.trimEnd().length;
    const range = document.createRange();
    range.setStart(last, length - 1);
    range.setEnd(last, length);
    const { right, top, bottom } = range.getBoundingClientRect();
    return { right, top, bottom };
  });
  if (end === null) throw new Error("no text in the block");
  return end;
}

export async function scrollReader(
  shown: Locator,
  to: "top" | "bottom",
): Promise<void> {
  await shown.evaluate((element, where) => {
    element.scrollTop = where === "top" ? 0 : element.scrollHeight;
  }, to);
}

export function lineCounter(page: Page, line: number): Locator {
  return taskPanel(page).getByRole("button", {
    name: new RegExp(`^\\d+ comments? on line ${String(line)}$`, "u"),
  });
}

export function sourceLine(page: Page, line: number): Locator {
  return taskPanel(page)
    .locator(`[data-source-comments] [data-index="${String(line - 1)}"] > div`)
    .first();
}

export function counterTint(page: Page, line: number): Promise<string> {
  return lineCounter(page, line).evaluate(
    (element) => getComputedStyle(element).backgroundColor,
  );
}

export type HighlightedLine = { text: string; line: number; active: boolean };

export function highlightedLines(page: Page): Promise<HighlightedLine[]> {
  return page.evaluate(() =>
    ["reader-comment", "reader-comment-active"].flatMap((name) =>
      [...(CSS.highlights.get(name) ?? [])].flatMap((painted) => {
        const range = document.createRange();
        range.setStart(painted.startContainer, painted.startOffset);
        range.setEnd(painted.endContainer, painted.endOffset);
        const start = range.startContainer;
        const element = start instanceof Element ? start : start.parentElement;
        const line = element?.closest<HTMLElement>("[data-line]")?.dataset.line;
        return line === undefined
          ? []
          : [
              {
                text: range.toString(),
                line: Number(line),
                active: name === "reader-comment-active",
              },
            ];
      }),
    ),
  );
}
