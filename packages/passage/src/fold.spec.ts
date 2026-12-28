import { describe, expect, it } from "vitest";

import { textFold } from "./fold.js";

type Step = string | { kept: string } | { split: true };

const SPLIT: Step = { split: true };

function folded(unit: boolean, steps: readonly Step[]) {
  const emitted: [string, number | null][] = [];
  const fold = textFold<number>({
    unit,
    emit: (character, source) => emitted.push([character, source]),
  });
  let at = 0;
  for (const step of steps) {
    if (typeof step !== "string" && "split" in step) {
      fold.split();
      continue;
    }
    const kept = typeof step !== "string";
    const text = kept ? step.kept : step;
    for (const character of text) {
      fold.push(character, { source: at, kept });
      at += 1;
    }
  }
  return { text: fold.text(), emitted };
}

describe("textFold in line mode", () => {
  it("folds runs of whitespace into one space, keeps a trailing one", () => {
    expect(folded(false, ["  a \n\t b  "]).text).toBe("a b ");
  });

  it("puts one break between split parts and none at the start", () => {
    expect(folded(false, [SPLIT, "a ", SPLIT, SPLIT, "b"]).text).toBe("a \nb");
  });

  it("keeps kept whitespace as is", () => {
    expect(folded(false, [{ kept: "  a\n\n" }]).text).toBe("  a\n\n");
  });

  it("emits a break without a source", () => {
    expect(folded(false, ["a", SPLIT, "b"]).emitted).toEqual([
      ["a", 0],
      ["\n", null],
      ["b", 1],
    ]);
  });
});

describe("textFold in unit mode", () => {
  it("drops leading and trailing whitespace, folds the rest", () => {
    expect(folded(true, ["  a \n\t b  "]).text).toBe("a b");
  });

  it("drops the space before a break and after it", () => {
    expect(folded(true, ["a ", SPLIT, " b"]).text).toBe("a\nb");
  });

  it("keeps kept whitespace inside the text but not after the end", () => {
    expect(folded(true, [{ kept: "  a\n  b\n\n" }]).text).toBe("  a\n  b");
  });

  it("emits a held space with the source of its first whitespace", () => {
    expect(folded(true, ["a", " \n", "b"]).emitted).toEqual([
      ["a", 0],
      [" ", 1],
      ["b", 3],
    ]);
  });
});
