import { CommandHelp } from "@repo/host/command/command-help";
import { COMMAND_TREE } from "@repo/host/command/command-tree";
import { asksJson, commandFirst } from "@repo/host/command/command-voice";
import { CommandLineReader } from "@repo/host/command/command-words";
import { describe, expect, it } from "vitest";

const RUN = ["tool", "run", "videos/resize", "--width", "320", "--json", "-h"];

describe("a command that passes words on", () => {
  it("keeps for itself what comes up to the name of the tool", () => {
    expect(COMMAND_TREE.ownWords(RUN)).toEqual([
      "tool",
      "run",
      "videos/resize",
    ]);
    expect(
      COMMAND_TREE.ownWords([
        "tool",
        "run",
        "--repo",
        "shop",
        "--trust",
        "a",
        "--trust",
      ]),
    ).toEqual(["tool", "run", "--repo", "shop", "--trust", "a"]);
    expect(COMMAND_TREE.ownWords(["task", "list", "--json"])).toHaveLength(3);
  });

  it("leaves the options of the tool to the tool", () => {
    expect(asksJson(RUN)).toBe(false);
    expect(new CommandHelp(COMMAND_TREE).wordsAsked(RUN)).toBeNull();
    const { words, options, shared } = new CommandLineReader(COMMAND_TREE).read(
      ["tool", "run", "--trust", ...RUN.slice(2), "-", "--", "x"],
    );
    expect(words).toEqual({
      tool: "videos/resize",
      args: [...RUN.slice(3), "-", "--", "x"],
    });
    expect(options).toMatchObject({ trust: true, repo: null });
    expect(shared.json).toBe(false);
  });

  it("reads its own options before the name, and those said first", () => {
    expect(asksJson(commandFirst(["--json", ...RUN.slice(0, 5)]))).toBe(true);
    expect(commandFirst(["--json", "tool", "run", "a", "--b"])).toEqual([
      "tool",
      "run",
      "--json",
      "a",
      "--b",
    ]);
    expect(
      new CommandHelp(COMMAND_TREE).wordsAsked(["tool", "run", "--help"]),
    ).toEqual(["tool", "run"]);
  });
});
