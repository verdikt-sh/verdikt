import { describe, expect, it } from "vitest";

import {
  withAnchor,
  withFullPage,
  withLines,
  withoutTab,
  withTabMoved,
  withView,
} from "~/features/reader/lib/tab-moves";
import type { TabPlace } from "~/lib/panel-search";
import { enterTask, rememberPanel } from "~/lib/task-panels";

const SHOWN = {
  view: "list",
  tabs: ["a.md", "b.md", "c.md"],
  doc: "b.md",
  at: "rollout",
  dv: "source" as const,
  lines: "12-30",
  dw: 700,
};

function leftAt(path: string, place: TabPlace): void {
  enterTask("one");
  rememberPanel("one", { tabs: [path], doc: path, ...place });
}

describe("withoutTab", () => {
  it("shows the tab that takes the closed one's place, at the top when it was never read", () => {
    expect(withoutTab(SHOWN, "b.md")).toEqual({
      view: "list",
      tabs: ["a.md", "c.md"],
      doc: "c.md",
      at: undefined,
      dv: undefined,
      lines: undefined,
      dw: 700,
    });
  });

  it("shows the tab that takes the closed one's place where it was left", () => {
    leftAt("z.md", { at: "rollout", dv: "source" });

    expect(
      withoutTab({ tabs: ["y.md", "z.md"], doc: "y.md", lines: "4" }, "y.md"),
    ).toEqual({
      tabs: ["z.md"],
      doc: "z.md",
      at: "rollout",
      dv: "source",
      lines: undefined,
    });
  });

  it("shows the new last tab when the last one closes", () => {
    expect(withoutTab({ ...SHOWN, doc: "c.md" }, "c.md")).toMatchObject({
      tabs: ["a.md", "b.md"],
      doc: "b.md",
    });
  });

  it("keeps the tab on display and its place when another one closes", () => {
    expect(withoutTab(SHOWN, "a.md")).toEqual({
      ...SHOWN,
      tabs: ["b.md", "c.md"],
    });
  });

  it("takes every key of the panel out when the last tab closes, but the width", () => {
    expect(
      withoutTab({ tabs: ["a.md"], doc: "a.md", full: true, dw: 700 }, "a.md"),
    ).toEqual({
      tabs: undefined,
      doc: undefined,
      full: undefined,
      at: undefined,
      dv: undefined,
      lines: undefined,
      dw: 700,
    });
  });

  it("changes nothing for a tab that is not open", () => {
    expect(withoutTab(SHOWN, "d.md")).toBe(SHOWN);
  });
});

it("writes the source view, and takes it out for the rendered one", () => {
  expect(withView({ doc: "a.md" }, "source")).toEqual({
    doc: "a.md",
    dv: "source",
  });
  expect(withView(SHOWN, "rendered")).toMatchObject({ dv: undefined });
});

it("writes the lines, and takes them out when cleared", () => {
  expect(withLines({}, "4-8")).toEqual({ lines: "4-8" });
  expect(withLines(SHOWN, null)).toMatchObject({ lines: undefined });
});

it("writes the anchor read, and takes it out at the top", () => {
  expect(withAnchor({}, "rollout")).toEqual({ at: "rollout" });
  expect(withAnchor(SHOWN, null)).toMatchObject({ at: undefined });
});

describe("withTabMoved", () => {
  it("moves the tab on display before the tab it is dropped on", () => {
    expect(withTabMoved(SHOWN, { path: "b.md", index: 0 })).toEqual({
      ...SHOWN,
      tabs: ["b.md", "a.md", "c.md"],
    });
  });

  it("moves a tab to the end", () => {
    expect(withTabMoved(SHOWN, { path: "b.md", index: 3 })).toEqual({
      ...SHOWN,
      tabs: ["a.md", "c.md", "b.md"],
    });
  });

  it("shows a tab that was not on display, where it was left", () => {
    leftAt("c.md", { at: "risks" });

    expect(withTabMoved(SHOWN, { path: "c.md", index: 0 })).toEqual({
      view: "list",
      tabs: ["c.md", "a.md", "b.md"],
      doc: "c.md",
      at: "risks",
      dv: undefined,
      lines: undefined,
      dw: 700,
    });
  });

  it("changes nothing for a tab that is not open", () => {
    expect(withTabMoved(SHOWN, { path: "z.md", index: 0 })).toBe(SHOWN);
  });
});

describe("withFullPage", () => {
  it("opens and leaves the full page", () => {
    expect(withFullPage(SHOWN, true)).toEqual({ ...SHOWN, full: true });
    expect(withFullPage({ ...SHOWN, full: true }, false)).toEqual({
      ...SHOWN,
      full: undefined,
    });
  });

  it("never opens it without a tab on display", () => {
    expect(withFullPage({}, true)).toEqual({ full: undefined });
  });
});
