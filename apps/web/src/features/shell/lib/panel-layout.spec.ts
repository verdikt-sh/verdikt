import { describe, expect, it } from "vitest";

import {
  asksFullPage,
  fitPanels,
  fitReading,
  foldedSides,
  headerInset,
  PANEL_BOUNDS,
  type PanelLayout,
  type PanelsLayout,
  readingRoom,
  readWidths,
  rightPanelMode,
  sameWidths,
  toGroupLayout,
  WINDOW_CONTROLS_WIDTH,
} from "~/features/shell/lib/panel-layout";
import { boundWidth, READING_BOUNDS } from "~/lib/panel-search";

const LIST = PANEL_BOUNDS.right;

type Wanted = number | "folded";

function panel(width: Wanted): PanelLayout {
  return width === "folded"
    ? { width: 300, folded: true }
    : { width, folded: false };
}

function intent(sidebar: Wanted, right: Wanted): PanelsLayout {
  return { sidebar: panel(sidebar), right: panel(right) };
}

describe("fitPanels", () => {
  it("gives each panel the width it wants when the main panel keeps 440 px", () => {
    expect(
      fitPanels(intent(340, 380), { width: 1280, kept: "right", right: LIST }),
    ).toEqual({ sidebar: 340, right: 380 });
  });

  it("gives a folded panel no width", () => {
    expect(
      fitPanels(intent("folded", 300), {
        width: 1280,
        kept: "right",
        right: LIST,
      }),
    ).toEqual({ sidebar: 0, right: 300 });
  });

  it("narrows the panel that yields before the kept one", () => {
    expect(
      fitPanels(intent(340, 520), { width: 1280, kept: "right", right: LIST }),
    ).toEqual({ sidebar: 320, right: 520 });
    expect(
      fitPanels(intent(420, 300), {
        width: 1100,
        kept: "sidebar",
        right: LIST,
      }),
    ).toEqual({ sidebar: 420, right: 240 });
  });

  it("folds the panel that yields once it would fall under its minimum, then narrows the kept one", () => {
    expect(
      fitPanels(intent(300, 300), { width: 720, kept: "right", right: LIST }),
    ).toEqual({
      sidebar: 0,
      right: 280,
    });
    expect(
      fitPanels(intent(300, 380), { width: 720, kept: "sidebar", right: LIST }),
    ).toEqual({ sidebar: 280, right: 0 });
  });

  it("narrows a lone panel to the room left by the main panel", () => {
    expect(
      fitPanels(intent(300, "folded"), {
        width: 720,
        kept: "right",
        right: LIST,
      }),
    ).toEqual({ sidebar: 280, right: 0 });
  });

  it("folds the kept panel too when not even its minimum fits", () => {
    expect(
      fitPanels(intent(300, 300), { width: 600, kept: "sidebar", right: LIST }),
    ).toEqual({ sidebar: 0, right: 0 });
    expect(
      fitPanels(intent(300, 300), { width: 300, kept: "right", right: LIST }),
    ).toEqual({
      sidebar: 0,
      right: 0,
    });
  });
});

it("bounds and rounds a width to its panel", () => {
  expect(boundWidth(PANEL_BOUNDS.sidebar, 100)).toBe(200);
  expect(boundWidth(PANEL_BOUNDS.sidebar, 312.6)).toBe(313);
  expect(boundWidth(PANEL_BOUNDS.right, 2000)).toBe(520);
  expect(boundWidth(READING_BOUNDS, 2000)).toBe(2000);
  expect(boundWidth(READING_BOUNDS, 100)).toBe(380);
});

function readingWindow(width: number) {
  return { width, right: READING_BOUNDS };
}

describe("fitReading", () => {
  const reading = { width: 620, folded: false };
  const sidebar = { width: 260, folded: false };

  it("keeps the sidebar and gives the reader the width it wants when it fits", () => {
    expect(
      fitReading({ sidebar, right: reading }, readingWindow(1440)),
    ).toEqual({
      sidebar: 260,
      right: 620,
    });
  });

  it("narrows the reader before the sidebar, as far as 380 px", () => {
    expect(
      fitReading(
        { sidebar, right: { width: 820, folded: false } },
        readingWindow(1440),
      ),
    ).toEqual({ sidebar: 260, right: 740 });
    expect(
      fitReading({ sidebar, right: reading }, readingWindow(1280)),
    ).toEqual({
      sidebar: 260,
      right: 580,
    });
  });

  it("folds the sidebar, then narrows the reader to the room left", () => {
    expect(
      fitReading({ sidebar, right: reading }, readingWindow(1000)),
    ).toEqual({
      sidebar: 0,
      right: 560,
    });
  });

  it("narrows the sidebar rather than fold it when the reader then fits", () => {
    expect(
      fitReading(
        { sidebar, right: { width: 380, folded: false } },
        readingWindow(1040),
      ),
    ).toEqual({ sidebar: 220, right: 380 });
  });

  it("folds the reader once not even 380 px fit", () => {
    expect(fitReading({ sidebar, right: reading }, readingWindow(800))).toEqual(
      {
        sidebar: 0,
        right: 0,
      },
    );
  });

  it("gives a folded reader no width", () => {
    expect(
      fitReading(
        { sidebar, right: { width: 620, folded: true } },
        readingWindow(1440),
      ),
    ).toEqual({ sidebar: 260, right: 0 });
  });
});

describe("readingRoom", () => {
  const sidebar = { width: 260, folded: false };

  it("goes as far as the main panel's minimum beside the sidebar", () => {
    expect(readingRoom(sidebar, 1440)).toEqual({ sidebar: 260, right: 740 });
    expect(readingRoom(sidebar, 2560)).toEqual({ sidebar: 260, right: 1860 });
  });

  it("takes the room of a folded sidebar", () => {
    expect(readingRoom({ width: 260, folded: true }, 1440)).toEqual({
      sidebar: 0,
      right: 1000,
    });
  });

  it("folds the sidebar of a window too narrow for both", () => {
    expect(readingRoom(sidebar, 1040)).toEqual({ sidebar: 0, right: 600 });
  });
});

describe("asksFullPage", () => {
  it("waits for the drag to pass the room by as much as a panel folds", () => {
    expect(asksFullPage({ dragged: 740, room: 740 })).toBe(false);
    expect(asksFullPage({ dragged: 810, room: 740 })).toBe(false);
    expect(asksFullPage({ dragged: 811, room: 740 })).toBe(true);
  });

  it("never asks in a window without room for the reader", () => {
    expect(asksFullPage({ dragged: 700, room: 0 })).toBe(false);
  });
});

it("reads the right panel's mode from the task, its tabs and the screen", () => {
  expect(rightPanelMode({ taskId: "one", tabs: 2, list: false })).toBe(
    "reading",
  );
  expect(rightPanelMode({ taskId: "one", tabs: 0, list: true })).toBe("list");
  expect(rightPanelMode({ taskId: "one", tabs: 0, list: false })).toBe("none");
  expect(rightPanelMode({ taskId: null, tabs: 2, list: false })).toBe("none");
  expect(rightPanelMode({ taskId: null, tabs: 2, list: true })).toBe("list");
  expect(
    rightPanelMode({ taskId: null, tabs: 0, list: false, script: true }),
  ).toBe("script");
});

it("turns pixel widths into the group's percentages and back", () => {
  const layout = toGroupLayout({ sidebar: 200, right: 0 }, 800);

  expect(layout).toEqual({ sidebar: 25, main: 75, "right-panel": 0 });
  expect(readWidths(layout, 800)).toEqual({ sidebar: 200, right: 0 });
  expect(readWidths({}, 800)).toEqual({ sidebar: 0, right: 0 });
});

it("tells widths apart only by a whole pixel", () => {
  expect(
    sameWidths({ sidebar: 300.4, right: 0 }, { sidebar: 300, right: 0 }),
  ).toBe(true);
  expect(
    sameWidths({ sidebar: 300, right: 279 }, { sidebar: 300, right: 280 }),
  ).toBe(false);
});

it("reads a panel without width as folded", () => {
  expect(foldedSides({ sidebar: 0.2, right: 280 })).toEqual({
    sidebar: true,
    right: false,
  });
});

describe("headerInset", () => {
  it("keeps the room of the window controls on macOS", () => {
    expect(headerInset({ platform: "darwin", fullScreen: false })).toBe(
      WINDOW_CONTROLS_WIDTH,
    );
  });

  it("keeps none in full screen, where macOS hides the controls", () => {
    expect(headerInset({ platform: "darwin", fullScreen: true })).toBe(0);
  });

  it("keeps none outside macOS, or outside the desktop app", () => {
    expect(headerInset({ platform: "linux", fullScreen: false })).toBe(0);
    expect(headerInset({ platform: "win32", fullScreen: false })).toBe(0);
    expect(headerInset({ platform: null, fullScreen: false })).toBe(0);
  });
});
