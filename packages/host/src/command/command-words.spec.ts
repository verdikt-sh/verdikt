import { COMMAND_EXIT } from "@repo/host/command/command-exit";
import { CommandRefusal } from "@repo/host/command/command-refusal";
import { COMMAND_TREE } from "@repo/host/command/command-tree";
import {
  CommandLineReader,
  durationOf,
} from "@repo/host/command/command-words";
import { describe, expect, it } from "vitest";

const reader = new CommandLineReader(COMMAND_TREE);

function refusalOf(argv: readonly string[]): CommandRefusal {
  try {
    reader.read(argv);
  } catch (error) {
    if (error instanceof CommandRefusal) {
      return error;
    }
    throw error;
  }
  throw new Error("the words were accepted");
}

describe("the words of a command", () => {
  it("names the command by its noun and verb, or by one word", () => {
    expect(reader.read(["task", "list"]).entry.name).toBe("task list");
    expect(reader.read(["search", "login", "page"])).toMatchObject({
      entry: { name: "search" },
      words: { words: ["login", "page"] },
    });
  });

  it("reads options before, after and glued to their value", () => {
    const line = reader.read([
      "document",
      "read",
      "--task=7f3a",
      "plan.md",
      "--path",
    ]);

    expect(line.words).toEqual({ document: "plan.md" });
    expect(line.options).toEqual({ path: true });
    expect(line.shared.task).toBe("7f3a");
  });

  it("takes what follows -- as words, dashes included", () => {
    const line = reader.read(["comment", "reply", "7f3a", "--", "--no-verify"]);

    expect(line.words).toEqual({ thread: "7f3a", text: "--no-verify" });
  });

  it("keeps every value of an option given several times", () => {
    expect(
      reader.read([
        "task",
        "new",
        "/ship",
        "--input",
        "client=acme",
        "--input",
        "change=copy",
      ]).options.input,
    ).toEqual(["client=acme", "change=copy"]);
  });

  it("leaves the task out when the words left are one short", () => {
    expect(reader.read(["task", "rename", "Fix the login"])).toMatchObject({
      ownObject: "task",
      words: { task: "", title: "Fix the login" },
    });
    expect(reader.read(["task", "archive"])).toMatchObject({
      ownObject: "task",
      words: { task: [] },
    });
    expect(
      reader.read(["session", "press", "7f3a", "1", "Enter"]),
    ).toMatchObject({
      ownObject: null,
      words: { session: "7f3a", key: ["1", "Enter"] },
    });
  });

  it("leaves an optional word null", () => {
    expect(reader.read(["run", "show"]).words).toEqual({ run: null });
    expect(reader.read(["flow", "suggest", "ship", "client"]).words).toEqual({
      flow: "ship",
      input: "client",
      query: null,
    });
  });

  it.each([
    [["taks", "list"], 'Did you mean "task list"?', "verdikt help task list"],
    [["taks"], 'Did you mean "task"?', "verdikt help task"],
    [
      ["task", "archve", "7f3a"],
      'Did you mean "task archive"?',
      "verdikt help task archive",
    ],
    [["task"], 'Say what to do with "task".', "verdikt help task"],
    [
      ["task", "list", "--need-you"],
      "Did you mean --needs-you?",
      "verdikt help task list",
    ],
    [
      ["document", "delete"],
      "needs <document>",
      "verdikt help document delete",
    ],
    [
      ["comment", "reply", "7f3a", "Fixed", "in", "main"],
      "Put quotes",
      "verdikt help comment reply",
    ],
    [["task", "new", "x", "--repo"], "--repo needs a value", null],
    [["task", "list", "--json=yes"], "--json takes no value", null],
    [
      ["task", "restore", "7f3a", "--wait", "--timeout", "soon"],
      "--timeout takes a duration",
      null,
    ],
  ])("refuses %j and says what to type", (...[argv, message, help]) => {
    const refusal = refusalOf(argv);

    expect(refusal.exit).toBe(COMMAND_EXIT.mistyped);
    expect(refusal.message).toContain(message);
    expect(refusal.help).toBe(help ?? refusal.help);
  });

  it.each([
    ["flow run", "task new"],
    ["flow start", "task new"],
    ["flow play", "task new"],
    ["run new", "task new"],
    ["run start", "task new"],
    ["task create", "task new"],
    ["task start", "task new"],
    ["create task", "task new"],
    ["list tasks", "task list"],
    ["tasks list", "task list"],
    ["task ls", "task list"],
    ["task rm", "task archive"],
    ["task delete", "task archive"],
    ["task close", "task archive"],
    ["document rm", "document delete"],
    ["comment close", "comment resolve"],
    ["comment new", "comment add"],
    ["document open", "document read"],
    ["document cat", "document read"],
    ["task find", "search"],
    ["find login", "search"],
    ["task share", "task move-to-organization"],
    ["settings list", "preference list"],
    ["setting set", "preference set"],
    ["config show", "preference list"],
    ["org list", "organization list"],
    ["run retry", "run again"],
    ["step retry", "step rerun"],
    ["session say", "session send"],
    ["session show", "session screen"],
    ["session view", "session screen"],
    ["session open", "session screen"],
    ["session cat", "session screen"],
    ["session print", "session screen"],
    ["session read", "session screen"],
    ["session status", "session list"],
    ["comment read", "comment list"],
    ["session search", "search"],
    ["session find", "search"],
    ["task grep", "search"],
  ])("%s is understood as %s", (typed, name) => {
    const refusal = refusalOf(typed.split(" "));

    expect(refusal.exit).toBe(COMMAND_EXIT.mistyped);
    expect(refusal.message).toContain(`"${name}"`);
    expect(refusal.help).toBe(`verdikt help ${name}`);
  });

  it("shows how a flow starts to whoever tries to run one", () => {
    expect(refusalOf(["flow", "run"]).message).toContain(
      "verdikt task new '/ship' --input version=2",
    );
  });

  it("points to the command that takes the option", () => {
    const refusal = refusalOf([
      "task",
      "move",
      "7f3a",
      "--organization",
      "northwind",
    ]);
    expect(refusal.message).toContain('"task move-to-organization" does.');
    expect(refusal.help).toBe("verdikt help task move-to-organization");
  });

  it("takes a text from the standard input, and nothing else", () => {
    expect(
      reader.read(["comment", "reply", "7f3a", "-"], "Fixed.\n").words,
    ).toEqual({ thread: "7f3a", text: "Fixed." });
    expect(() => reader.read(["task", "show", "-"], "x")).toThrow(
      "<task> does not take it",
    );
    expect(() => reader.read(["comment", "reply", "7f3a", "-"], "")).toThrow(
      "nothing came on it",
    );
  });

  it("never offers the noun just typed, and says what it has", () => {
    const { message } = refusalOf(["session", "qwzx"]);
    expect(message).toContain('"session" has no "qwzx". It has: new, on, off');
    expect(message).not.toContain("Did you mean");
  });

  it("names the options a command takes when it does not know one", () => {
    expect(refusalOf(["task", "list", "--mine"]).message).toBe(
      '"task list" does not take --mine. It takes: --needs-you, --archived, --json, --watch.',
    );
    expect(refusalOf(["task", "list", "-j"]).message).toBe(
      '"task list" does not take -j. Did you mean --json?',
    );
  });

  it("says that a secret is never typed on the line", () => {
    expect(refusalOf(["secret", "set", "TOKEN", "abc"]).message).toMatch(
      /never typed on the line.+--stdin/u,
    );
  });

  it.each([
    ["task", "new", "x"],
    ["session", "new", "x"],
    ["question", "show", "7f3a"],
  ])("refuses the --timeout of %s %s without --wait", (...argv) => {
    expect(refusalOf([...argv, "--timeout", "5m"]).message).toBe(
      "--timeout goes with --wait.",
    );
    expect(
      reader.read([...argv, "--wait", "--timeout", "5m"]).shared.timeoutMs,
    ).toBe(300_000);
  });

  it("refuses a wait no timer can hold", () => {
    expect(
      refusalOf(["task", "restore", "7f3a", "--timeout", "9999h"]).message,
    ).toBe("--timeout goes up to 596h.");
  });

  it("bounds the wait for an answer of a command that may ask", () => {
    expect(
      reader.read(["document", "delete", "plan.md", "--timeout", "2s"]).shared
        .timeoutMs,
    ).toBe(2000);
    expect(refusalOf(["task", "pin", "7f3a", "--timeout", "2s"]).message).toBe(
      '"task pin" does not take --timeout. It takes: --json.',
    );
  });

  it("reads a duration in seconds unless it names its unit", () => {
    expect(durationOf("90")).toBe(90_000);
    expect(durationOf("30m")).toBe(1_800_000);
    expect(durationOf("soon")).toBeNull();
  });
});
