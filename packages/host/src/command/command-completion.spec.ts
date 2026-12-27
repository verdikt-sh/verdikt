import { execFileSync } from "node:child_process";

import {
  CommandCompletion,
  COMPLETION_SHELLS,
} from "@repo/host/command/command-completion";
import { COMMAND_TREE } from "@repo/host/command/command-tree";
import { describe, expect, it } from "vitest";

const completion = new CommandCompletion(COMMAND_TREE);

function completedByBash(...words: readonly string[]): string[] {
  const line = ["verdikt", ...words].map((word) => `'${word}'`).join(" ");
  const said = execFileSync(
    "/bin/bash",
    [
      "--noprofile",
      "--norc",
      "-c",
      [
        completion.scriptOf("bash"),
        `COMP_WORDS=(${line})`,
        `COMP_CWORD=${String(words.length)}`,
        "_verdikt",
        'printf "%s\\n" "${COMPREPLY[@]}"',
      ].join("\n"),
    ],
    { encoding: "utf8" },
  );
  return said.split("\n").filter((word) => word !== "");
}

describe("the completion of the command", () => {
  it.each(COMPLETION_SHELLS)("names every command in %s", (shell) => {
    const script = completion.scriptOf(shell);
    const missing = COMMAND_TREE.entries.filter(
      ({ noun, verb }) =>
        !script.includes(noun) || (verb !== null && !script.includes(verb)),
    );
    expect(missing).toEqual([]);
  });

  it("completes a noun, a verb, then an option, in a real bash", () => {
    expect(completedByBash("comm")).toEqual(["comment", "command-line"]);
    expect(completedByBash("comment", "re")).toContain("reply");
    expect(completedByBash("task", "archive", "--dr")).toEqual(["--dry-run"]);
    expect(completedByBash("report", "create", "a", "--bro")).toEqual([
      "--browser",
    ]);
    expect(completedByBash("search", "--js")).toEqual(["--json"]);
  });

  it("completes after help what it completes without it", () => {
    expect(completedByBash("help", "comm")).toEqual([
      "comment",
      "command-line",
    ]);
    expect(completedByBash("help", "comment", "re")).toContain("reply");
  });
});
