import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  commandsPage,
  type PageCommand,
  touchesCommands,
} from "./commands-page.mts";

const LIST: PageCommand = {
  noun: "task",
  command: "task list",
  help: "List your tasks",
  effect: "Reads",
  examples: ["verdikt task list"],
  undo: null,
  options: [["--watch", "Keep printing as it changes"]],
};
const HELP: PageCommand = {
  ...LIST,
  noun: "help",
  command: "help [words...]",
  help: "Say a | b",
  examples: ["verdikt help comment"],
  options: [],
};

describe("commandsPage", () => {
  const page = commandsPage({
    groups: [["task"]],
    commands: [HELP, LIST],
    screens: [{ name: "terminal.resize", because: "Follows the window" }],
  });

  it("puts a command under its noun, with its options and its example", () => {
    assert.match(page, /## `task`\n\n\| Command/u);
    assert.match(page, /\| `task list` \| List your tasks \| Reads \| {2}\|/u);
    assert.match(page, / {2}- `--watch`: Keep printing as it changes/u);
    assert.match(page, /```sh\nverdikt task list\n```/u);
  });

  it("keeps a noun that no group names, after the others", () => {
    assert.ok(page.indexOf("## `help`") > page.indexOf("## `task`"));
    assert.match(page, /Say a \\\| b/u);
  });

  it("says why a screen has no command", () => {
    assert.match(page, /\| `terminal\.resize` \| Follows the window \|/u);
  });
});

describe("touchesCommands", () => {
  it("is touched by the cards, the help and the page alone", () => {
    assert.equal(touchesCommands("packages/sdk/src/task.commands.ts"), true);
    assert.equal(touchesCommands("docs/commands.md"), true);
    assert.equal(
      touchesCommands("packages/host/src/command/command-help.ts"),
      true,
    );
    assert.equal(touchesCommands("packages/sdk/src/task.contract.ts"), false);
    assert.equal(
      touchesCommands("packages/host/src/command/command-help.spec.ts"),
      false,
    );
  });
});
