import { CommandHelp } from "@repo/host/command/command-help";
import { laidOut } from "@repo/host/command/command-layout";
import { COMMAND_TREE } from "@repo/host/command/command-tree";
import { COMMAND_NOUNS } from "@repo/sdk/commands";
import { describe, expect, it } from "vitest";

const help = new CommandHelp(COMMAND_TREE);

function shown(words: readonly string[]): string {
  return laidOut(help.pageOf(words).text, null);
}

describe("CommandHelp", () => {
  it("names every noun once on the first page, but the help itself", () => {
    const told = COMMAND_NOUNS.flatMap(({ nouns }) => nouns);
    expect(told.toSorted()).toEqual(
      COMMAND_TREE.nouns
        .filter((noun) => noun !== "help" && noun !== "completion")
        .toSorted(),
    );
    expect(laidOut(help.firstPage().text, null).length).toBeLessThan(2400);
  });

  it("reads what is asked for from help, --help, -h and no word at all", () => {
    expect(help.wordsAsked([])).toEqual([]);
    expect(help.wordsAsked(["--help"])).toEqual([]);
    expect(help.wordsAsked(["help", "comment", "reply"])).toEqual([
      "comment",
      "reply",
    ]);
    expect(help.wordsAsked(["comment", "reply", "7f3a", "-h"])).toEqual([
      "comment",
      "reply",
    ]);
    expect(
      help.wordsAsked(["comment", "reply", "7f3a", "--", "-h"]),
    ).toBeNull();
  });

  it("lists the verbs of a noun with what each one does", () => {
    const page = shown(["document"]);
    expect(page).toContain("document list");
    expect(page).toMatch(/document delete <document\.\.\.> .*asks the user/u);
  });

  it("explains one command with its options, its example and its undo", () => {
    const page = shown(["task", "archive"]);
    expect(page).toContain("verdikt task archive <task...>");
    expect(page).toContain("--dry-run");
    expect(page).toContain("Example: verdikt task archive 7f3a");
    expect(page).toContain("Undo: verdikt task restore <task>");
  });

  it.each(["question answer", "tool answer"])(
    "names --yes in the help of %s",
    (name) => {
      expect(shown(name.split(" "))).toContain("--yes");
    },
  );

  it.each([
    ["answer a comment", "comment reply"],
    ["delete a document", "document delete"],
    ["stop a run", "run stop"],
    ["put away a task", "task archive"],
    ["share a task", "task move-to-organization"],
    ["tasks that wait for someone", "task list"],
    ["waiting", "task list"],
    ["run a flow", "task new"],
    ["play a flow", "task new"],
    ["start a flow", "task new"],
    ["wait for a task to finish", "run show"],
    ["wait for the end of a run", "run show"],
    ["wait", "run show"],
    ["restart a failed step", "step rerun"],
    ["go back to a step", "run restart"],
    ["restart from a step", "run restart"],
    ["restart from an earlier step", "run restart"],
    ["why did a step fail", "step logs"],
    ["error", "step logs"],
    ["default editor", "open move"],
    ["reorder", "open move"],
    ["shortcuts", "shortcut list"],
    ["change a setting", "preference set"],
    ["send to my team", "task move-to-organization"],
  ])("finds what a person means by %s", (words, name) => {
    const { commands, found } = help.pageOf([words]);
    expect(found).toBe(true);
    expect(commands.slice(0, 5).map((entry) => entry.name)).toContain(name);
    expect(commands.length).toBeLessThanOrEqual(5);
  });

  it.each([
    ["find a conversation", "search"],
    ["create a session with a prompt", "session new"],
    ["start a session in a task", "session new"],
    ["restart a failed step", "step rerun"],
    ["delete a task", "task archive"],
    ["read a conversation", "session conversation"],
    ["login", "organization connect"],
    ["read a comment", "comment list"],
  ])("puts first what %s means", (words, name) => {
    expect(help.pageOf([words]).commands[0]?.name).toBe(name);
  });

  it("never prints an example twice", () => {
    for (const { name } of COMMAND_TREE.entries) {
      const examples = shown(name.split(" "))
        .split("\n")
        .filter((line) => line.startsWith("Example: "));
      expect(new Set(examples).size).toBe(examples.length);
    }
  });

  it("keeps the second column in its place on a narrow screen", () => {
    const { text } = help.pageOf(["task", "new"]);
    const lines = laidOut(text, 80).split("\n");
    const options = lines.slice(3, lines.indexOf("", 3));
    expect(Math.max(...options.map((line) => line.length))).toBeLessThanOrEqual(
      80,
    );
    const at = options[0]?.search(/(?<=\S {2,})\S/u) ?? 0;
    for (const line of options) {
      expect(line.startsWith("  ")).toBe(true);
      expect(line.slice(at - 2, at)).toBe("  ");
      expect(line.charAt(at)).not.toBe(" ");
    }
  });

  it("says how a flow starts on the page of the flows", () => {
    expect(shown(["flow"])).toContain(
      "Start one: verdikt task new '/ship' --input version=2",
    );
  });

  it("says that a text can come from the standard input", () => {
    expect(shown(["comment", "add"])).toContain('write "-" in its place');
    expect(shown(["comment", "resolve"])).not.toContain("standard input");
  });

  it("shows in brackets the task a command can guess, never the one it must be given", () => {
    expect(shown(["task", "pin"])).toContain("verdikt task pin [task...]");
    expect(shown(["task", "rename"])).toContain(
      "verdikt task rename [task] <title>",
    );
    expect(shown(["task", "off"])).toContain("verdikt task off <task...>");
  });

  it("tells a script about --yes where a terminal would ask", () => {
    expect(shown(["document", "delete"])).toContain("--yes");
    expect(shown(["document", "list"])).not.toContain("--yes");
  });

  it.each([
    ["add a session", "session new"],
    ["turn off notifications", "notification set"],
    ["mute notifications", "notification set"],
    ["rerun", "step rerun"],
    ["move task to org", "task move-to-organization"],
    ["start a flow", "task new"],
    ["change the theme", "preference theme"],
    ["stop a flow", "run stop"],
    ["new comment", "comment add"],
  ])("puts first the command that does it: %s", (asked, name) => {
    expect(help.pageOf([asked]).commands[0]?.name).toBe(name);
  });

  it("matches nothing rather than a command about something else", () => {
    const page = help.pageOf(["create a pull request"]);
    expect(page.found).toBe(false);
    expect(page.text).toContain('No command matches "create a pull request".');
  });

  it("offers no public report for a pull request", () => {
    expect(help.pageOf(["publish a pull request"]).text).not.toContain(
      "report create",
    );
  });

  it("never comes back empty", () => {
    const page = help.pageOf(["qwzx"]);
    expect(page.found).toBe(false);
    expect(page.text).toContain('No command matches "qwzx".');
    expect(page.text).toContain("verdikt help <word>");
  });
});
