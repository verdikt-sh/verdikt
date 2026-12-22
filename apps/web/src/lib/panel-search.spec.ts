import { beforeEach, describe, expect, it, vi } from "vitest";

import type * as PanelSearchModule from "~/lib/panel-search";

let panel: typeof PanelSearchModule;

beforeEach(async () => {
  vi.resetModules();
  panel = await import("~/lib/panel-search");
});

describe("validatePanelSearch", () => {
  it("reads nothing from a search without the panel's keys", () => {
    expect(panel.validatePanelSearch({ view: "list" })).toEqual({});
  });

  it("keeps each tab once, in order, and shows the first by default", () => {
    expect(
      panel.validatePanelSearch({
        tabs: ["plan.md", "src/a.ts", "plan.md", 7, ""],
      }),
    ).toEqual({ tabs: ["plan.md", "src/a.ts"], doc: "plan.md" });
  });

  it("reads a lone tab written as a string", () => {
    expect(panel.validatePanelSearch({ tabs: "plan.md" })).toEqual({
      tabs: ["plan.md"],
      doc: "plan.md",
    });
  });

  it("adds the file on display to the tabs when they lack it", () => {
    expect(
      panel.validatePanelSearch({ tabs: ["plan.md"], doc: "notes.md" }),
    ).toEqual({ tabs: ["plan.md", "notes.md"], doc: "notes.md" });
    expect(panel.validatePanelSearch({ doc: "notes.md" })).toEqual({
      tabs: ["notes.md"],
      doc: "notes.md",
    });
  });

  it("drops a path longer than the host reads", () => {
    expect(panel.validatePanelSearch({ tabs: ["x".repeat(1025)] })).toEqual({});
  });

  it("opens the full page only with a file on display", () => {
    expect(panel.validatePanelSearch({ full: true })).toEqual({});
    expect(
      panel.validatePanelSearch({ doc: "plan.md", full: true }),
    ).toMatchObject({
      full: true,
    });
    expect(
      panel.validatePanelSearch({ doc: "plan.md", full: "true" }),
    ).toMatchObject({ full: true });
    expect(
      panel.validatePanelSearch({ doc: "plan.md", full: 1 }),
    ).not.toHaveProperty("full");
  });

  it("rounds the reading width and keeps it above its minimum, however wide", () => {
    expect(panel.validatePanelSearch({ dw: 2000 })).toEqual({ dw: 2000 });
    expect(panel.validatePanelSearch({ dw: 12 })).toEqual({ dw: 380 });
    expect(panel.validatePanelSearch({ dw: "700.4" })).toEqual({ dw: 700 });
    expect(panel.validatePanelSearch({ dw: "wide" })).toEqual({});
  });

  it("reads back as strings the anchor and the lines the URL turned into numbers", () => {
    expect(panel.validatePanelSearch({ at: 12, lines: 30 })).toEqual({
      at: "12",
      lines: "30",
    });
    expect(
      panel.validatePanelSearch({ at: "rollout", lines: "12-30" }),
    ).toEqual({
      at: "rollout",
      lines: "12-30",
    });
  });

  it("drops lines it cannot read and a view it does not know", () => {
    expect(
      panel.validatePanelSearch({ lines: "0-3", dv: "rendered", at: "" }),
    ).toEqual({});
    expect(panel.validatePanelSearch({ dv: "source" })).toEqual({
      dv: "source",
    });
  });

  it("reads the variant a file is compared with as a single name", () => {
    expect(panel.validatePanelSearch({ cmp: "terse" })).toEqual({
      cmp: "terse",
    });
    expect(panel.validatePanelSearch({ cmp: "../terse" })).toEqual({});
    expect(panel.validatePanelSearch({ cmp: ".." })).toEqual({});
    expect(panel.validatePanelSearch({ cmp: "" })).toEqual({});
  });

  it("ignores the comment column a link from an older version asks for", () => {
    expect(panel.validatePanelSearch({ doc: "a.md", cc: 1 })).toEqual({
      tabs: ["a.md"],
      doc: "a.md",
    });
  });
});

it("tells whether a search holds a key the panel keeps", () => {
  expect(panel.hasPanelKeys({})).toBe(false);
  expect(panel.hasPanelKeys({ full: true })).toBe(false);
  expect(panel.hasPanelKeys({ tabs: undefined, dw: undefined })).toBe(false);
  expect(panel.hasPanelKeys({ dw: 700 })).toBe(true);
  expect(panel.hasPanelKeys({ tabs: ["plan.md"] })).toBe(true);
});

it("shows the full page only for a file on display in a task", () => {
  const shown: PanelSearchModule.PanelSearch = {
    tabs: ["plan.md"],
    doc: "plan.md",
    full: true,
  };

  expect(panel.isFullPage({ taskId: "task", search: { ...shown } })).toBe(true);
  expect(panel.isFullPage({ taskId: null, search: { ...shown } })).toBe(false);
  expect(
    panel.isFullPage({ taskId: "task", search: { ...shown, doc: undefined } }),
  ).toBe(false);
  expect(
    panel.isFullPage({ taskId: "task", search: { ...shown, full: undefined } }),
  ).toBe(false);
});

it("writes each key it is given out of a search, and picks the ones set", () => {
  expect(panel.cleared(panel.PLACE_KEYS)).toEqual({
    at: undefined,
    dv: undefined,
    lines: undefined,
    cmp: undefined,
  });
  expect(
    panel.picked(
      { tabs: ["plan.md"], doc: undefined, full: true, dw: 700 },
      panel.RETAINED_KEYS,
    ),
  ).toEqual({ tabs: ["plan.md"], dw: 700 });
});

it("keeps every key of the panel but the full page", () => {
  expect(panel.PANEL_KEYS.toSorted()).toEqual([
    "at",
    "cmp",
    "doc",
    "dv",
    "dw",
    "full",
    "lines",
    "tabs",
  ]);
  expect(panel.RETAINED_KEYS).not.toContain("full");
});

it("bounds a width and rounds it", () => {
  expect(panel.boundWidth(panel.READING_BOUNDS, 2000)).toBe(2000);
  expect(panel.boundWidth(panel.READING_BOUNDS, 100)).toBe(380);
  expect(panel.boundWidth(panel.READING_BOUNDS, 612.6)).toBe(613);
});

describe("withFullPage", () => {
  it("opens and leaves the full page", () => {
    const shown = { tabs: ["a.md", "b.md"], doc: "b.md", dw: 700 };

    expect(panel.withFullPage(shown, true)).toEqual({ ...shown, full: true });
    expect(panel.withFullPage({ ...shown, full: true }, false)).toEqual({
      ...shown,
      full: undefined,
    });
  });

  it("never opens it without a tab on display", () => {
    expect(panel.withFullPage({}, true)).toEqual({ full: undefined });
  });
});
