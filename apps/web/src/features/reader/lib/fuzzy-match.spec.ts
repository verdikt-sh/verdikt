import { describe, expect, it } from "vitest";

import {
  createFileSearch,
  type FuzzyMatch,
  fuzzyMatch,
} from "~/features/reader/lib/fuzzy-match";

const FILES = [
  "README.md",
  "docs/adr/0012-main-routes.md",
  "docs/plan.md",
  "src/api/rate-limit.ts",
  "src/api/router.ts",
  "src/main/rate.ts",
  "src/main/router.ts",
  "src/ui/logo.png",
  "test/rate-limit.spec.ts",
];

function simpleSearch(files: readonly string[], query: string) {
  const matches = files
    .map((path, index) => ({ match: fuzzyMatch(query, path), index }))
    .flatMap(({ match, index }) => (match === null ? [] : [{ match, index }]))
    .toSorted((a, b) => b.match.score - a.match.score || a.index - b.index)
    .map(({ match }) => match);
  return { matches: matches.slice(0, 60), total: matches.length };
}

function manyFiles(count: number): string[] {
  return Array.from(
    { length: count },
    (_, index) => `pkg-${index % 7}/src/part-${index}/file-${index}.ts`,
  );
}

describe("fuzzyMatch", () => {
  it("matches the file name first, with the mockup's bonuses", () => {
    const match = fuzzyMatch("plan", "docs/plan.md");

    expect(match?.positions).toEqual([5, 6, 7, 8]);
    expect(match?.score).toBeCloseTo(69.4, 10);
  });

  it("falls back to the whole path when the name does not hold the query", () => {
    const match = fuzzyMatch("sr", "src/main.ts");

    expect(match?.positions).toEqual([0, 1]);
    expect(match?.score).toBeCloseTo(15.45, 10);
  });

  it("takes off up to 4 per character for a gap", () => {
    const close = fuzzyMatch("rt", "src/rate.ts");
    const far = fuzzyMatch("rs", "src/rate.ts");

    expect(close?.positions).toEqual([4, 6]);
    expect(close?.score).toBeCloseTo(9 + 1 - 0.5 + 40 - 0.55, 10);
    expect(far?.positions).toEqual([4, 10]);
    expect(far?.score).toBeCloseTo(9 + 1 - 2.5 + 40 - 0.55, 10);
  });

  it("ignores case and the spaces of the query", () => {
    expect(fuzzyMatch("Ra Te", "src/RATE.ts")?.positions).toEqual([4, 5, 6, 7]);
  });

  it("finds nothing when a character is missing", () => {
    expect(fuzzyMatch("zz", "src/rate.ts")).toBeNull();
  });

  it("drops a match whose letters are mostly scattered", () => {
    expect(fuzzyMatch("rate", "docs/adr/0012-main-routes.md")).toBeNull();
    expect(fuzzyMatch("ra", ".verdikt/tasks/task.md")).toBeNull();
  });

  it("keeps a match when half its letters follow each other or start a word", () => {
    expect(fuzzyMatch("rate", "src/api/router.ts")?.positions).toEqual([
      1, 4, 11, 12,
    ]);
    expect(fuzzyMatch("ra", "src/api/router.ts")?.positions).toEqual([1, 4]);
  });

  it("keeps a tight run that comes after the same letters scattered", () => {
    expect(fuzzyMatch("md", "readme.md")?.positions).toEqual([7, 8]);
    expect(fuzzyMatch("te", "src/state.ts")?.positions).toEqual([7, 8]);
    expect(fuzzyMatch("ab", "src/xaxab.ts")?.positions).toEqual([7, 8]);
  });

  it("matches a single letter anywhere", () => {
    expect(fuzzyMatch("o", "src/logo.png")?.positions).toEqual([5]);
  });

  it("ranks a dense file name above the same letters spread over a path", () => {
    const name = fuzzyMatch("router", "src/api/router.ts");
    const spread = fuzzyMatch("router", "src/rate/outer.ts");

    expect(name?.score).toBeGreaterThan(spread?.score ?? Infinity);
  });
});

describe("createFileSearch", () => {
  it("finds a file whose tight run follows the same letters scattered", () => {
    const search = createFileSearch(["settings.ts", "readme.md"]);

    expect(search.search("ts").total).toBe(1);
    expect(search.search("md").total).toBe(1);
  });

  it("keeps the best matches first, and counts every match", () => {
    const { matches, total } = createFileSearch(FILES).search("rate");

    expect(matches.map((match) => match.path)).toEqual([
      "src/main/rate.ts",
      "src/api/rate-limit.ts",
      "test/rate-limit.spec.ts",
      "src/api/router.ts",
    ]);
    expect(total).toBe(4);
  });

  it("finds nothing for a query of spaces", () => {
    expect(createFileSearch(FILES).search("  ")).toEqual({
      matches: [],
      total: 0,
    });
  });

  it("shows 60 matches at most, and says how many there are", () => {
    const files = manyFiles(500);

    const { matches, total } = createFileSearch(files).search("file");

    expect(matches).toHaveLength(60);
    expect(total).toBe(500);
  });

  it("gives the same answer as a plain search on each prefix of a query", () => {
    const files = [...manyFiles(3000), ...FILES];
    const search = createFileSearch(files);

    for (const query of [
      "s",
      "sr",
      "src",
      "srcm",
      "srcma",
      "srcmai",
      "srcmainr",
    ]) {
      const expected = simpleSearch(files, query);
      const found = search.search(query);
      expect(found.total).toBe(expected.total);
      expect(found.matches).toEqual<readonly FuzzyMatch[]>(expected.matches);
    }
  });

  it("still finds a file a longer query anchors, after a scattered prefix dropped it", () => {
    const search = createFileSearch(["src/xaxbc.ts"]);

    expect(search.search("ab").total).toBe(0);
    expect(search.search("abc").total).toBe(1);
  });

  it("searches the whole list again when the query no longer extends the last one", () => {
    const search = createFileSearch(FILES);

    expect(search.search("logo").total).toBe(1);
    expect(search.search("rate").total).toBe(4);
    expect(search.search("rat").total).toBe(simpleSearch(FILES, "rat").total);
  });
});
