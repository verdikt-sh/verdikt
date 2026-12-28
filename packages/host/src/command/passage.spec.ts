import { Passage } from "@repo/host/command/passage";
import { describe, expect, it } from "vitest";

const PLAN = [
  "---",
  "title: Hidden",
  "---",
  "# The plan",
  "",
  "Ship it next week, with **care**, as [agreed](https://a.example/notes), and read",
  "the `session_id` twice before anyone signs the paper of the release.",
  "",
  "- [ ] Ask the client twice",
  "  before the release",
  "- Ask the team",
  "",
  "| Who | When |",
  "| --- | --- |",
  "| Ada | Friday |",
  "",
  "```ts",
  "const a = [1];",
  "const b = 2;",
  "```",
  "",
  "Same",
  "",
  "Same",
].join("\n");

const NONE = { quote: null, line: null };

function quoted(quote: string, line: number | null = null) {
  return new Passage(PLAN).anchor({ quote, line });
}

describe("Passage", () => {
  it.each([
    { words: "next week", exact: "next week", unit: "block" },
    { words: "The plan", exact: "The plan", unit: "block" },
    { words: "Ask the client", exact: "Ask the client", unit: "list-item" },
    {
      words: "twice before the release",
      exact: "twice before the release",
      unit: "list-item",
    },
    { words: "Friday", exact: "Friday", unit: "table-cell" },
    { words: "const a = [1];", exact: "const a = [1];", unit: "code" },
    { words: "with **care**, as", exact: "with care, as", unit: "block" },
    { words: "with care", exact: "with care", unit: "block" },
    { words: "session_id", exact: "session_id", unit: "block" },
    { words: "the `session_id`", exact: "the session_id", unit: "block" },
    {
      words: "and read\n  the session_id",
      exact: "and read the session_id",
      unit: "block",
    },
    {
      words: "- [ ] Ask the client",
      exact: "Ask the client",
      unit: "list-item",
    },
  ])(
    "finds $words as it reads: $exact in a $unit",
    ({ words, exact, unit }) => {
      expect(quoted(words)).toMatchObject({ unit, exact });
    },
  );

  it("keeps the words around short ones, so the reader finds them again", () => {
    expect(quoted("next week")).toEqual({
      unit: "block",
      exact: "next week",
      prefix: "Ship it ",
      suffix: ", with care, as agreed, and read",
    });
    expect(
      quoted("twice before anyone signs the paper of the release."),
    ).toMatchObject({ prefix: null, suffix: null });
  });

  it.each([
    ["next month", "is not in the document"],
    ["a.example/notes", "is not in the document"],
    ["title: Hidden", "is not in the document"],
    ["  ", "--quote needs words"],
    ["Ask the", "is 2 times in the document, on lines 9 and 11."],
    ["Same", "is 2 times in the document, on lines 22 and 24."],
  ])("refuses to quote %j: it %s", (words, why) => {
    expect(() => quoted(words)).toThrow(why);
  });

  it("chooses between the same words by their line", () => {
    const anchor = quoted("Ask the", 11);
    expect(anchor).toMatchObject({ prefix: "", suffix: " team" });
    expect(new Passage(PLAN).lineOf(anchor)).toBe(11);
    expect(() => quoted("Ask the", 4)).toThrow(
      "is not on line 4. It is on lines 9 and 11.",
    );
    expect(() => quoted("Same", 22)).toThrow("reads the same in several");
  });

  it.each([
    [4, "The plan"],
    [10, "before the release"],
    [11, "Ask the team"],
    [15, "Ada"],
    [19, "const b = 2;"],
  ])("holds on to the words of line %i", (line, exact) => {
    expect(new Passage(PLAN).anchor({ quote: null, line })).toMatchObject({
      exact,
    });
  });

  it.each([
    [5, "has no words"],
    [2, "has no words"],
    [99, "has 24 lines"],
  ])("refuses line %i: it %s", (line, why) => {
    expect(() => new Passage(PLAN).anchor({ quote: null, line })).toThrow(why);
  });

  it("holds on to the first words of the document when none are quoted", () => {
    expect(new Passage(PLAN).anchor(NONE).exact).toBe("The plan");
    expect(new Passage("**Note** the date").anchor(NONE).exact).toBe(
      "Note the date",
    );
    expect(() => new Passage("\n\n").anchor(NONE)).toThrow("no words");
  });

  it("says a quote the document lost is on no line", () => {
    const anchor = quoted("next week");
    expect(new Passage(PLAN).lineOf(anchor)).toBe(6);
    expect(new Passage("# The plan").lineOf(anchor)).toBeNull();
  });
});
