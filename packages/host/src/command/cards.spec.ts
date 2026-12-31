import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import type { Actor } from "@repo/host/command/actor";
import { CommandGate, NO_FACTS } from "@repo/host/command/command-gate";
import { CommandHelp } from "@repo/host/command/command-help";
import { laidOut } from "@repo/host/command/command-layout";
import { COMMAND_TREE } from "@repo/host/command/command-tree";
import { CommandLineReader } from "@repo/host/command/command-words";
import { runnerOf } from "@repo/host/command/runners/index";
import { hostContract } from "@repo/sdk";
import {
  COMMAND_NOUNS,
  everyPlacedCard,
  procedureCommands,
  type WordedCard,
} from "@repo/sdk/commands";
import { describe, expect, it } from "vitest";

const HELP_AT_MOST = 80;
const FIRST_PAGE_AT_MOST = 2200;
const AGENT: Actor = { kind: "session", taskId: "t", sessionId: "s" };
const SCRIPT: Actor = { kind: "step", taskId: "t", runId: "r", seq: 1 };

const NEVER_SAID = [
  "chat",
  "machine",
  "merge request",
  "organisation",
  "pipeline",
  "repository",
  "ticket",
  "user",
  "workspace",
];

const ASKS_WHEN = {
  "leaves-sandbox": [
    "account add",
    "account sign-in",
    "automation approve",
    "automation change",
    "automation create",
    "automation look",
    "automation on",
    "automation resume",
    "automation run",
    "flow change",
    "flow create",
    "flow open",
    "flow suggest",
    "flow test",
    "flow write",
    "mcp sign-in",
    "open file",
    "open task",
    "run again",
    "run next",
    "run restart",
    "run work-from",
    "script run",
    "session new",
    "session on",
    "session send",
    "step continue",
    "step refresh",
    "step rerun",
    "task new",
    "task on",
    "task pick-up",
    "task restore",
    "task restore-worktree",
    "task retry-worktree",
    "tool change",
    "tool create",
    "tool open",
    "tool run",
    "tool write",
  ],
  "wider-rights": [
    "automation approve",
    "automation change",
    "automation create",
    "automation look",
    "automation on",
    "automation resume",
    "automation run",
    "flow change",
    "flow write",
    "preference set",
    "run again",
    "run next",
    "run restart",
    "session interrupt",
    "session new",
    "session on",
    "session send",
    "step continue",
    "step rerun",
    "task new",
    "task on",
    "tool change",
    "tool write",
  ],
  "person-awaited": [
    "run again",
    "run next",
    "run restart",
    "run work-from",
    "session interrupt",
    "session send",
    "step continue",
    "step rerun",
  ],
  "removes-lanes": ["run stop"],
  "new-audience": ["automation create", "preference set", "task new"],
  "adds-command": ["open set"],
  "rewrites-person": ["comment edit"],
} as const;

function exampleWords(example: string): string[] {
  return [...example.matchAll(/'([^']*)'|"([^"]*)"|(\S+)/gu)].map(
    ([, single, double, bare]) => single ?? double ?? bare ?? "",
  );
}

function procedures(table: object): string[] {
  return Object.entries(table).flatMap(([module, keys]) =>
    Object.keys(Object(keys)).map((key) => `${module}.${key}`),
  );
}

function wordsOn({ help, question, done, options }: WordedCard): string {
  return [
    help,
    question ?? "",
    done ?? "",
    ...Object.values(options ?? {}).map((option) => option.help),
  ]
    .join(" ")
    .toLowerCase();
}

const SOURCES = readdirSync(import.meta.dirname, { recursive: true })
  .map(String)
  .filter((file) => file.endsWith(".ts") && !file.endsWith(".spec.ts"))
  .map((file) => readFileSync(join(import.meta.dirname, file), "utf8"))
  .join("\n");

describe("the cards of the commands", () => {
  const { entries } = COMMAND_TREE;
  const named = entries.map((entry) => [entry.name, entry] as const);

  it("give each command one name, found under one noun of the first page", () => {
    const names = entries.map(({ name }) => name);
    expect(names.filter((name, at) => names.indexOf(name) !== at)).toEqual([]);
    const shown = new Set<string>([
      ...COMMAND_NOUNS.flatMap(({ nouns }) => nouns),
      "help",
      "completion",
    ]);
    expect(COMMAND_TREE.nouns.filter((noun) => !shown.has(noun))).toEqual([]);
  });

  it("place every procedure of the contract, and no other", () => {
    expect(procedures(procedureCommands).toSorted()).toEqual(
      procedures(hostContract).toSorted(),
    );
  });

  it("say why each procedure without a command has none", () => {
    expect(
      everyPlacedCard().flatMap(({ table, key, card }) =>
        "because" in card && !/\w+ \w+/u.test(card.because)
          ? [`${table}.${key}`]
          : [],
      ),
    ).toEqual([]);
  });

  it("say a procedure is part of a command only when the commands call it", () => {
    const parts = everyPlacedCard().filter(
      ({ table, card }) => table in hostContract && "partOf" in card,
    );
    expect(parts.length).toBeGreaterThan(20);
    expect(
      parts.flatMap(({ table, key }) =>
        new RegExp(String.raw`\.${key}\(|"${table}\.${key}"`, "u").test(SOURCES)
          ? []
          : [`${table}.${key}`],
      ),
    ).toEqual([]);
  });

  it("leave no noun of the first page without a command", () => {
    const nouns = COMMAND_NOUNS.flatMap((group) => group.nouns);
    expect(
      nouns.filter((noun) => COMMAND_TREE.verbsOf(noun).length === 0),
    ).toEqual([]);
  });

  it.each(named)("%s: says what it does in one short line", (_, { card }) => {
    expect(card.help.length).toBeLessThanOrEqual(HELP_AT_MOST);
    expect(card.help).not.toMatch(/\.$|\n/u);
  });

  it.each(named)("%s: uses the words of the glossaries", (_, { card }) => {
    const said = wordsOn(card);
    expect(
      NEVER_SAID.filter((word) =>
        new RegExp(`\\b${word}s?\\b`, "u").test(said),
      ),
    ).toEqual([]);
  });

  it.each(named)("%s: gives an example that reads", (name, { card }) => {
    const [program, ...argv] = exampleWords(card.example);
    expect(program).toBe("verdikt");
    expect(new CommandLineReader(COMMAND_TREE).read(argv).entry.name).toBe(
      name,
    );
  });

  it.each(named.filter(([, { card }]) => card.undo !== undefined))(
    "%s: is undone by a command that exists",
    (_, { card }) => {
      const [noun, verb] = (card.undo ?? "").split(" ");
      expect(COMMAND_TREE.named(`${noun ?? ""} ${verb ?? ""}`)).not.toBeNull();
    },
  );

  it.each(named)("%s: has a runner of its own", (name) => {
    expect(runnerOf(name)).not.toBeNull();
  });

  it("ask the person only what the plan says, by the rule it says", () => {
    const found = Object.fromEntries(
      Object.keys(ASKS_WHEN).map((rule) => [
        rule,
        entries
          .filter(({ card }) =>
            (card.asksWhen ?? []).some((held) => held === rule),
          )
          .map(({ name }) => name)
          .toSorted((left, right) => left.localeCompare(right)),
      ]),
    );
    expect(found).toEqual(ASKS_WHEN);
  });

  it.each(
    everyPlacedCard().flatMap(({ table, key, card }) =>
      "effect" in card && card.effect === "ask"
        ? [[`${table}.${key}`, card] as const]
        : [],
    ),
  )(
    "%s: never runs for an agent or a script before the person allowed it",
    (path, effect) => {
      const call = { path, effect, facts: { ...NO_FACTS, ownTask: true } };
      const gate = new CommandGate();
      expect(gate.verdictOf(AGENT, [call]).kind).not.toBe("go");
      expect(gate.verdictOf(SCRIPT, [call]).kind).not.toBe("go");
    },
  );

  it("read a text that starts with a dash after two dashes", () => {
    const { words } = new CommandLineReader(COMMAND_TREE).read([
      "comment",
      "reply",
      "7f3a",
      "--",
      "--not an option",
    ]);
    expect(Object.values(words)).toContain("--not an option");
  });

  it("fit the first page of help in what an agent reads at once", () => {
    const { text } = new CommandHelp(COMMAND_TREE).firstPage();
    expect(laidOut(text, null).length).toBeLessThanOrEqual(FIRST_PAGE_AT_MOST);
  });
});
