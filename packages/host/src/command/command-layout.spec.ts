import {
  laidOut,
  shownWidth,
  tableMarks,
  wrapped,
} from "@repo/host/command/command-layout";
import { describe, expect, it } from "vitest";

const LONG = "Rate limiting on the public API, by key and by address";

function rowsOf(title: string): string {
  return tableMarks([
    ["ID", "TITLE", "REPO"],
    ["a001", title, "storefront"],
  ]);
}

describe("the layout of a table", () => {
  it("shortens the longest column to fit a terminal", () => {
    const lines = laidOut(rowsOf(LONG), 40).split("\n");
    expect(lines.every((line) => shownWidth(line) <= 40)).toBe(true);
    expect(lines[1]).toContain("storefront");
  });

  it("gives up what matters least before it cuts a title short", () => {
    const title = "Rate limiting on the public API";
    const rows = tableMarks(
      [
        ["ID", "TITLE", "ORGANIZATION", "REPO", "BRANCH"],
        ["a001", title, "Acme", "storefront", `agent/${"x".repeat(40)}`],
      ],
      ["cut", "cut", "spare", "cut", "spare"],
    );
    const at = (width: number): string => laidOut(rows, width);
    expect(at(140)).toContain("x".repeat(40));
    expect(at(85)).toContain(title);
    expect(at(85)).toContain("BRANCH");
    expect(at(64)).toContain(title);
    expect(at(64)).not.toContain("BRANCH");
    expect(at(64)).toContain("ORGANIZATION");
    expect(at(50)).toContain(title);
    expect(at(50)).not.toContain("ORGANIZATION");
    expect(at(50).split("\n")[0]).toMatch(/^ID {4}TITLE +REPO$/u);
  });

  it("never cuts a command somebody copies", () => {
    const rows = [
      ["TITLE", "OPEN IT WITH"],
      [LONG, "verdikt document read plan.md --task a001"],
    ];
    expect(laidOut(tableMarks(rows, ["cut", "whole"]), 60)).toContain(
      "verdikt document read plan.md --task a001",
    );
  });

  it("keeps every value whole when nobody watches a terminal", () => {
    expect(laidOut(rowsOf(LONG), null)).toContain(LONG);
    expect(laidOut(rowsOf("x".repeat(200)), null)).toContain("x".repeat(200));
  });

  it("counts wide letters as two columns", () => {
    expect(shownWidth("日本語")).toBe(6);
    expect(shownWidth("👩‍💻 ok")).toBe(5);
    expect(shownWidth("e\u0301")).toBe(1);
    const [head = "", row = ""] = laidOut(rowsOf("日本語"), 80).split("\n");
    expect(shownWidth(head.slice(0, head.indexOf("REPO")))).toBe(
      shownWidth(row.slice(0, row.indexOf("storefront"))),
    );
  });

  it("leaves the text around a table alone, and two tables apart", () => {
    const text = `Before\n${rowsOf("One")}\n${rowsOf("Another one")}\nAfter`;
    expect(laidOut(text, 80).split("\n")).toEqual([
      "Before",
      "ID    TITLE  REPO",
      "a001  One    storefront",
      "ID    TITLE        REPO",
      "a001  Another one  storefront",
      "After",
    ]);
  });

  it("wraps a sentence between its words", () => {
    expect(wrapped("one two three", 7)).toEqual(["one two", "three"]);
  });

  it("folds a sentence in its column instead of cutting it", () => {
    const rows = [
      ["task list", "List your tasks and what each one is doing right now"],
      ["task on", "Turn tasks on"],
    ];
    expect(
      laidOut(tableMarks(rows, ["whole", "folded"]), 40).split("\n"),
    ).toEqual([
      "task list  List your tasks and what each",
      "           one is doing right now",
      "task on    Turn tasks on",
    ]);
  });
});
