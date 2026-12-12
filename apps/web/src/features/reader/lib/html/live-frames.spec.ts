import { expect, it } from "vitest";

import { liveFrames } from "~/features/reader/lib/html/live-frames";

const TABS = ["a.html", "b.html", "c.html", "d.html", "e.html", "f.html"];

function shownInTurn(paths: readonly string[], tabs = TABS): readonly string[] {
  return paths.reduce<readonly string[]>(
    (recent, doc) => liveFrames(recent, { tabs, doc }),
    [],
  );
}

it("keeps a page alive behind the tabs shown after it", () => {
  const tabs = [...TABS, "notes.md"];

  expect(shownInTurn(["a.html", "notes.md"], tabs)).toEqual(["a.html"]);
  expect(shownInTurn(["a.html", "b.html", "a.html"], tabs)).toEqual([
    "a.html",
    "b.html",
  ]);
});

it("keeps five pages alive at most, and drops the one shown least recently", () => {
  expect(
    shownInTurn([
      "a.html",
      "b.html",
      "c.html",
      "d.html",
      "e.html",
      "a.html",
      "f.html",
    ]),
  ).toEqual(["f.html", "a.html", "e.html", "d.html", "c.html"]);
});

it("counts no page for a file read as text", () => {
  expect(shownInTurn(["a.htm", "a.md"], ["a.htm", "a.md"])).toEqual([]);
});

it("keeps nothing alive for a tab that was never shown, or was closed", () => {
  expect(liveFrames([], { tabs: TABS, doc: null })).toEqual([]);
  expect(
    liveFrames(["a.html", "b.html"], { tabs: ["b.html"], doc: "b.html" }),
  ).toEqual(["b.html"]);
});
