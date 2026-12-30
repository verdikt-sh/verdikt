import { readYaml, type YamlRead } from "@repo/core/libs/yaml/yaml";
import { describe, expect, it } from "vitest";

const NESTED = ["inputs:", "  env:", "    type: choice", "timeout: 5m"].join(
  "\n",
);

const BOMB = [
  "",
  "a: &a [x, x, x, x, x, x, x, x, x]",
  "b: &b [*a, *a, *a, *a, *a, *a, *a, *a, *a]",
  "c: &c [*b, *b, *b, *b, *b, *b, *b, *b, *b]",
  "d: [*c, *c, *c, *c, *c, *c, *c, *c, *c]",
].join("\n");

function read(text: string): YamlRead {
  const yaml = readYaml(text);
  if (yaml.kind === "refused") {
    throw new Error(yaml.cause);
  }
  return yaml;
}

describe("readYaml", () => {
  it("answers the value the text holds", () => {
    expect(read(NESTED).value).toEqual({
      inputs: { env: { type: "choice" } },
      timeout: "5m",
    });
  });

  it("answers null for a text that holds nothing", () => {
    expect(read("").value).toBeNull();
  });

  it.each([
    [["inputs"], 1],
    [["inputs", "env", "type"], 3],
    [["timeout"], 4],
  ])("says that %j is written on line %i", (path, line) => {
    expect(read(NESTED).lineOf(path)).toBe(line);
  });

  it("answers the line of the last key it finds on the way to a missing one", () => {
    expect(read(NESTED).lineOf(["inputs", "env", "options"])).toBe(2);
    expect(read(NESTED).lineOf(["outputs"])).toBe(1);
  });

  it("refuses a text that is not YAML, with the cause and its line, the position left out", () => {
    const refused = readYaml("a: 1\nb: [1, 2\n");

    expect(refused).toMatchObject({ kind: "refused", line: 2 });
    expect(refused).toHaveProperty(
      "cause",
      expect.not.stringMatching(/ at line \d/u),
    );
  });

  it("refuses a text whose aliases multiply, at its first written line", () => {
    expect(readYaml(BOMB)).toEqual({
      kind: "refused",
      cause: "it holds too many aliases",
      line: 2,
    });
  });
});
