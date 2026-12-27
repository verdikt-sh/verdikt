import { expect, type Locator, type Page, test } from "@playwright/test";

import {
  boardCards,
  boardColumns,
  boardScroller,
  CARD_OVERSCAN,
  CARD_STEP,
  COLUMN_OVERSCAN,
  COLUMN_STEP,
  myColumn,
  openBoard,
} from "./board-screen.js";
import { checkServer, installHostClientProbe } from "./host-client-probe.js";
import { TIMING_TAG, withApp } from "./launch-app.js";
import {
  longTasksSeen,
  recordLongTasks,
  watchLongTasks,
} from "./long-tasks.js";
import {
  startRecordingRenders,
  stopRecordingRenders,
  windowRecordingRenders,
} from "./render-budget.js";
import { connect, openApp, openOrganization } from "./server-screen.js";
import { syncStatus } from "./sync-screen.js";
import { NORTHWIND, TestServer } from "./test-server.js";

const MANY_CARDS = { VERDIKT_FAKE_TEAM: "5000" };

type Size = { width: number; height: number };

function scripted(): TestServer {
  const server = new TestServer(test.info().outputPath("test-server"));
  server.write(NORTHWIND);
  return server;
}

function scrollerSize(page: Page): Promise<Size> {
  return boardScroller(page).evaluate((element) => ({
    width: element.clientWidth,
    height: element.clientHeight,
  }));
}

function columnsBound({ width }: Size): number {
  return Math.ceil(width / COLUMN_STEP) + 2 * COLUMN_OVERSCAN + 1;
}

function cardsBound({ width, height }: Size): number {
  const perColumn = Math.ceil(height / CARD_STEP) + 2 * CARD_OVERSCAN + 1;
  return columnsBound({ width, height }) * perColumn;
}

function scrollThrough(
  scroller: Locator,
  axis: "scrollLeft" | "scrollTop",
): Promise<void> {
  return scroller.evaluate(
    (element, key) =>
      new Promise<void>((resolve) => {
        const end =
          key === "scrollLeft"
            ? element.scrollWidth - element.clientWidth
            : element.scrollHeight - element.clientHeight;
        const step =
          (key === "scrollLeft" ? element.clientWidth : element.clientHeight) *
          2;
        const scroll = (): void => {
          element[key] = Math.min(element[key] + step, end);
          if (element[key] < end) {
            requestAnimationFrame(scroll);
            return;
          }
          setTimeout(resolve, 500);
        };
        requestAnimationFrame(scroll);
      }),
    axis,
  );
}

test(
  "a Board of 5000 cards mounts only the columns and cards it shows, and scrolls both ways, its long tasks recorded",
  { tag: TIMING_TAG },
  async () => {
    const server = scripted();
    await withApp(
      test.info().outputPath("user-data"),
      async (app) => {
        const page = await openApp(app, "light");
        await openOrganization(app, page);
        await connect(page);
        await openBoard(page);
        const size = await scrollerSize(page);

        expect(await boardColumns(page).count()).toBeLessThanOrEqual(
          columnsBound(size),
        );
        expect(await boardCards(page).count()).toBeLessThanOrEqual(
          cardsBound(size),
        );

        await watchLongTasks(page);
        await scrollThrough(boardScroller(page), "scrollTop");
        await scrollThrough(boardScroller(page), "scrollLeft");

        recordLongTasks(
          "Board of 5,000 cards: scroll both ways",
          await longTasksSeen(page),
        );
        await expect(boardCards(page).first()).toBeVisible();
        expect(await boardColumns(page).count()).toBeLessThanOrEqual(
          columnsBound(size),
        );
        expect(await boardCards(page).count()).toBeLessThanOrEqual(
          cardsBound(size),
        );
      },
      { env: { ...server.env, ...MANY_CARDS } },
    );
  },
);

test(
  "a card that changes on the server renders only that card",
  { tag: TIMING_TAG },
  async () => {
    const server = scripted();
    await withApp(
      test.info().outputPath("user-data"),
      async (app) => {
        const page = await windowRecordingRenders(app);
        await installHostClientProbe(page, test.info().outputPath("probe"));
        await openOrganization(app, page);
        await connect(page);
        await openBoard(page);
        const changing = myColumn(page).getByRole("link").first();
        await checkServer(page);
        await expect(syncStatus(page)).toHaveText("Synced");
        const before = await changing.textContent();

        await startRecordingRenders(page);
        await expect
          .poll(async () => {
            await checkServer(page);
            return changing.textContent();
          })
          .not.toBe(before);
        const renders = await stopRecordingRenders(page, [changing]);

        expect(renders.count).toBeGreaterThan(0);
        expect(renders.outside).toEqual([]);
      },
      { env: { ...server.env, ...MANY_CARDS } },
    );
  },
);
