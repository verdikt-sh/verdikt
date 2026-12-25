import { comparePaths } from "@repo/core/libs/paths/path-order";
import { describe, expect, it } from "vitest";

function bytes(path: string): Buffer {
  return Buffer.from(path.replaceAll("/", "\0"), "utf8");
}

describe("comparePaths", () => {
  it("puts the paths in the order ripgrep walks a folder, folder by folder", () => {
    expect(
      ["a.ts", "a-c.ts", "B/x", "a/b.ts", "_z", "a"].toSorted(comparePaths),
    ).toEqual(["B/x", "_z", "a", "a/b.ts", "a-c.ts", "a.ts"]);
  });

  it("orders names by code point, as their UTF-8 bytes are", () => {
    expect(
      ["\u{1F600}.md", "Ａ.md", "é.md", "e.md"].toSorted(comparePaths),
    ).toEqual(["e.md", "é.md", "Ａ.md", "\u{1F600}.md"]);
  });

  it("orders every pair as their UTF-8 bytes, a separator first", () => {
    const names = [
      ..."\u0001-.0a\u{D7FF}\u{E000}\u{FFFF}\u{10000}\u{103FF}\u{10400}\u{10FFFF}",
    ];
    const paths = ["", ...names, ...names.map((name) => `a/${name}`), "a//b"];
    const pairs = paths.flatMap((left) =>
      paths.map((right) => [left, right] as const),
    );

    expect(
      pairs.filter(
        ([left, right]) =>
          Math.sign(comparePaths(left, right)) !==
          Buffer.compare(bytes(left), bytes(right)),
      ),
    ).toEqual([]);
  });
});
