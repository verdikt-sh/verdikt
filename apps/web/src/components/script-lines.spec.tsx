import type { ScriptDiffLine } from "@repo/sdk";
import { render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { NoResizeObserver } from "~/__tests__/jsdom-stubs";
import { ScriptLines } from "~/components/script-lines";

function same(text: string, at: number): ScriptDiffLine {
  return { change: "same", before: at, after: at, text };
}

function replaced(at: number): ScriptDiffLine[] {
  return [
    { change: "removed", before: at, after: null, text: "old" },
    { change: "added", before: null, after: at, text: "new" },
  ];
}

function headersOf(lines: ScriptDiffLine[]): string[] {
  render(
    <ScriptLines
      label="videos/search.py"
      content=""
      diff={{ added: 1, removed: 1, lines }}
      hunks
    />,
  );
  return screen.queryAllByText(/^@@ /u).map((header) => header.textContent);
}

beforeEach(() => {
  vi.stubGlobal("ResizeObserver", NoResizeObserver);
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(600);
  vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockReturnValue(20);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("ScriptLines", () => {
  it("starts the header of a helper that alone changed at the numbers of its lines", () => {
    expect(
      headersOf([
        same("--- videos/_client.py", 11),
        ...replaced(12),
        same("end", 13),
      ]),
    ).toEqual(["@@ -11,3 +11,3 @@"]);
  });

  it("gives a script and its helper a header each when lines between them are left out", () => {
    expect(
      headersOf([
        ...replaced(1),
        same("run()", 2),
        same("--- videos/_client.py", 11),
        ...replaced(12),
      ]),
    ).toEqual(["@@ -1,2 +1,2 @@", "@@ -11,2 +11,2 @@"]);
  });

  it("shows around a change no line from across what is left out", () => {
    expect(
      headersOf([
        ...replaced(1),
        same("--- videos/_client.py", 11),
        same("a", 12),
        same("b", 13),
        same("c", 14),
        same("d", 15),
        ...replaced(16),
      ]),
    ).toEqual(["@@ -1,1 +1,1 @@", "@@ -13,4 +13,4 @@"]);
  });

  it("gives each change of one file the numbers of its lines", () => {
    const lines = Array.from({ length: 9 }, (_, at) => same("x", at + 2));

    expect(headersOf([...replaced(1), ...lines, ...replaced(11)])).toEqual([
      "@@ -1,4 +1,4 @@",
      "@@ -8,4 +8,4 @@",
    ]);
  });

  it("keeps in one piece the side of a diff that leaves out the lines of the other side", () => {
    const [removed] = replaced(2);

    expect(
      headersOf([
        same("a", 1),
        ...(removed === undefined ? [] : [removed]),
        { change: "same", before: 3, after: 6, text: "b" },
      ]),
    ).toEqual(["@@ -1,3 +1,2 @@"]);
  });

  it("places a file that came at line 0 of what was there", () => {
    expect(
      headersOf([{ change: "added", before: null, after: 1, text: "new" }]),
    ).toEqual(["@@ -0,0 +1,1 @@"]);
  });
});
