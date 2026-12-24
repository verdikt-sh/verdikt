import { expect, it } from "vitest";

import {
  lineAttribute,
  lineNumberOf,
  MARKED_LINES,
  marksByLine,
  rangeOfColumns,
  type SourceMark,
  toggledOf,
} from "~/features/reader/lib/anchor/line-marks";

function markOf(id: string, line: number): SourceMark {
  return { id, line, columns: null, exact: "the plan" };
}

it("groups the marks by source line, in mark order", () => {
  const byLine = marksByLine([
    markOf("t1", 3),
    markOf("t2", 7),
    markOf("t3", 3),
  ]);

  expect([...byLine]).toEqual([
    [3, ["t1", "t3"]],
    [7, ["t2"]],
  ]);
});

it("closes a line whose threads hold the selected one", () => {
  expect(toggledOf({ ids: ["t1", "t2"], selected: "t2" })).toBeNull();
});

it("opens the first thread of a line that does not hold the selected one", () => {
  expect(toggledOf({ ids: ["t1", "t2"], selected: "t9" })).toBe("t1");
  expect(toggledOf({ ids: ["t1", "t2"], selected: null })).toBe("t1");
});

it("opens nothing on a line with no thread", () => {
  expect(toggledOf({ ids: [], selected: null })).toBeNull();
});

function lineOf(html: string): HTMLElement {
  const span = document.createElement("span");
  span.innerHTML = html;
  return span;
}

function textOfRange(range: StaticRange | null): string | null {
  if (range === null) return null;
  const live = document.createRange();
  live.setStart(range.startContainer, range.startOffset);
  live.setEnd(range.endContainer, range.endOffset);
  return live.toString();
}

it("covers the columns of a line written as one text", () => {
  const text = lineOf("We limit every token");
  const range = rangeOfColumns({ text, columns: [3, 8], exact: "limit" });
  expect(textOfRange(range)).toBe("limit");
  expect(range?.startContainer).toBe(text.firstChild);
});

it("covers the columns inside a coloured line", () => {
  const text = lineOf(
    '<span data-ink="1">const</span> limit <span data-ink="2">=</span> 100;',
  );
  const range = rangeOfColumns({ text, columns: [6, 11], exact: "limit" });
  expect(textOfRange(range)).toBe("limit");
});

it("covers a quote across two coloured pieces", () => {
  const text = lineOf(
    '<span data-ink="1">const</span> limit <span data-ink="2">= 100</span>;',
  );
  const range = rangeOfColumns({
    text,
    columns: [6, 15],
    exact: "limit = 1",
  });
  expect(textOfRange(range)).toBe("limit = 1");
  expect(range?.startContainer).not.toBe(range?.endContainer);
});

it("counts the columns in UTF-16 units past an emoji", () => {
  const range = rangeOfColumns({
    text: lineOf("😀 the plan"),
    columns: [3, 11],
    exact: "the plan",
  });
  expect(textOfRange(range)).toBe("the plan");
});

it("covers the end of a line that keeps its carriage return", () => {
  const range = rangeOfColumns({
    text: lineOf("the plan\r"),
    columns: [4, 8],
    exact: "plan",
  });
  expect(textOfRange(range)).toBe("plan");
});

it("covers nothing when the line no longer shows the quote there", () => {
  expect(
    rangeOfColumns({
      text: lineOf("We limit every token"),
      columns: [3, 8],
      exact: "token",
    }),
  ).toBeNull();
  expect(
    rangeOfColumns({ text: lineOf("short"), columns: [3, 8], exact: "rt" }),
  ).toBeNull();
});

it("covers nothing for an empty or reversed span of columns", () => {
  const text = lineOf("We limit every token");
  expect(rangeOfColumns({ text, columns: [3, 3], exact: "" })).toBeNull();
  expect(rangeOfColumns({ text, columns: [8, 3], exact: "" })).toBeNull();
});

it("covers nothing past the text of the line", () => {
  const text = lineOf("short");
  expect(rangeOfColumns({ text, columns: [30, 35], exact: "" })).toBeNull();
});

it("covers nothing for an empty quote over real columns", () => {
  const text = lineOf("We limit every token");
  expect(rangeOfColumns({ text, columns: [3, 8], exact: "" })).toBeNull();
});

it("writes the line number in one attribute that its selectors read", () => {
  const text = lineOf("line");
  for (const [name, value] of Object.entries(lineAttribute(12))) {
    text.setAttribute(name, String(value));
  }
  expect(text.matches(MARKED_LINES)).toBe(true);
  expect(lineNumberOf(text)).toBe(12);
  expect(lineAttribute(null)).toEqual({});
});
