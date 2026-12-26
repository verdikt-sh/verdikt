import { describe, expect, it } from "vitest";

import {
  withAnchor,
  withLines,
  withOtherView,
  withoutTab,
  withoutTabs,
  withTabAt,
  withTabBeside,
  withTabMoved,
  withTabNumbered,
  withTabSwapped,
  withVersionGone,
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

function listed(): boolean {
  return true;
}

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

describe("withTabAt", () => {
  it("puts the tab back where it was and shows it", () => {
    expect(withTabAt(SHOWN, { path: "d.md", index: 1 })).toMatchObject({
      tabs: ["a.md", "d.md", "b.md", "c.md"],
      doc: "d.md",
    });
  });

  it("puts it last when fewer tabs are left", () => {
    expect(withTabAt(SHOWN, { path: "d.md", index: 9 })).toMatchObject({
      tabs: ["a.md", "b.md", "c.md", "d.md"],
    });
  });
});

describe("withTabBeside", () => {
  it("shows the next tab, and goes around the ends", () => {
    expect(withTabBeside(SHOWN, { step: 1, listed })).toMatchObject({
      doc: "c.md",
    });
    expect(
      withTabBeside({ ...SHOWN, doc: "c.md" }, { step: 1, listed }),
    ).toMatchObject({
      doc: "a.md",
    });
    expect(
      withTabBeside({ ...SHOWN, doc: "a.md" }, { step: -1, listed }),
    ).toMatchObject({
      doc: "c.md",
    });
  });

  it("changes nothing with one tab, or none", () => {
    const one = { tabs: ["a.md"], doc: "a.md", lines: "1-2" };
    expect(withTabBeside(one, { step: 1, listed })).toBe(one);
    expect(withTabBeside({}, { step: 1, listed })).toEqual({});
  });
});

describe("the tabs a panel does not list", () => {
  const search = { tabs: ["a.md", "gone.md", "c.md"], doc: "a.md" };

  it("are passed over by the next tab and by the number of a tab", () => {
    expect(
      withTabBeside(search, { step: 1, listed: (path) => path !== "gone.md" }),
    ).toMatchObject({
      doc: "c.md",
    });
    expect(
      withTabNumbered(search, {
        index: 1,
        listed: (path) => path !== "gone.md",
      }),
    ).toMatchObject({ doc: "c.md" });
  });

  it("leave the last listed one on display, from which the next one counts", () => {
    expect(
      withTabBeside(
        { ...search, doc: "gone.md" },
        { step: 1, listed: (path) => path !== "gone.md" },
      ),
    ).toMatchObject({ doc: "a.md" });
  });
});

describe("withTabNumbered", () => {
  it("shows the tab at its index, the last one at -1, and none past the end", () => {
    expect(withTabNumbered(SHOWN, { index: 0, listed })).toMatchObject({
      doc: "a.md",
    });
    expect(withTabNumbered(SHOWN, { index: -1, listed })).toMatchObject({
      doc: "c.md",
    });
    expect(withTabNumbered(SHOWN, { index: 7, listed })).toBe(SHOWN);
  });
});

describe("withOtherView", () => {
  it("goes from the rendered view to the source and back", () => {
    expect(withOtherView(SHOWN).dv).toBeUndefined();
    expect(withOtherView({ ...SHOWN, dv: undefined }).dv).toBe("source");
  });
});

describe("withTabSwapped", () => {
  it("puts another file in the place of a tab and shows it, from its first line", () => {
    expect(withTabSwapped(SHOWN, { from: "b.md", to: "d.md" })).toEqual({
      ...SHOWN,
      tabs: ["a.md", "d.md", "c.md"],
      doc: "d.md",
      at: undefined,
      dv: undefined,
      lines: undefined,
    });
  });

  it("keeps a single tab when the file it swaps to is already open", () => {
    expect(withTabSwapped(SHOWN, { from: "b.md", to: "c.md" }).tabs).toEqual([
      "a.md",
      "c.md",
    ]);
  });
});

it("closes several tabs at once, and shows the one left", () => {
  expect(withoutTabs(SHOWN, ["b.md", "c.md"])).toMatchObject({
    tabs: ["a.md"],
    doc: "a.md",
  });
});

it("reopens the changes of a variant in the place of the ones of its step", () => {
  const step = ".verdikt/runs/ship-1/try";
  expect(
    withTabAt(
      { tabs: ["a.md", `${step}/terse/`], doc: "a.md" },
      { path: `${step}/careful/`, index: 0 },
    ),
  ).toMatchObject({
    tabs: [`${step}/careful/`, "a.md"],
    doc: `${step}/careful/`,
  });
});

describe("withVersionGone", () => {
  it("shows the next version in the place of the one deleted, or closes its tab", () => {
    const files = ["b.md", "b-original.md"];
    expect(withVersionGone(SHOWN, { files, next: "b2.md" })).toMatchObject({
      tabs: ["a.md", "b2.md", "c.md"],
      doc: "b2.md",
    });
    expect(withVersionGone(SHOWN, { files, next: null })).toMatchObject({
      tabs: ["a.md", "c.md"],
      doc: "c.md",
    });
  });

  it("stays on the tab shown when the version deleted was in another", () => {
    expect(withVersionGone(SHOWN, { files: ["a.md"], next: "a2.md" })).toEqual({
      ...SHOWN,
      tabs: ["a2.md", "b.md", "c.md"],
    });
  });

  it("opens nothing when no tab holds the version", () => {
    expect(withVersionGone(SHOWN, { files: ["z.md"], next: "y.md" })).toBe(
      SHOWN,
    );
  });
});
