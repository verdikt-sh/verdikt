import { suite } from "../../kit/cases.js";
import { procedureHasACommand as rule } from "./procedure-has-a-command.js";
import { plantSdk } from "./sdk-sandbox.js";

const inTree = plantSdk({
  files: {
    "task.commands.ts":
      'export const taskCommands = {\n  list: { command: "task list" },\n  "archive": { command: "task archive <task...>" },\n};\n',
  },
});
const contractOf = (...keys) =>
  `export const taskContract = { ${keys.map((key) => `${key}: oc.output(x)`).join(", ")} };`;
const card = (body) => `export const repoCommands = { list: ${body} };`;

suite(rule, {
  accepts: [
    {
      title: "a contract whose every procedure has a card",
      file: inTree("task.contract.ts"),
      source: contractOf("list", "archive"),
    },
    {
      title: "a card that is part of a command of another file",
      file: inTree("repo.commands.ts"),
      source: card('{ partOf: "task archive", effect: "read" }'),
    },
    {
      title: "a card that says why it has no command",
      file: inTree("repo.commands.ts"),
      source: card('{ none: "window", because: "It moves the window" }'),
    },
    {
      title: "an ask that says what it asks for",
      file: inTree("repo.commands.ts"),
      source: card('{ effect: "ask", asks: "cannot-undo" }'),
    },
    {
      title: "another file of the sdk",
      file: inTree("index.ts"),
      source: 'export const part = { partOf: "nothing" };',
    },
  ],
  rejects: [
    {
      title: "a procedure with no card",
      file: inTree("task.contract.ts"),
      source: contractOf("list", "restore"),
      problems: [{ says: /`restore` has no card in `task\.commands\.ts`/ }],
    },
    {
      title: "a contract with no table of cards",
      file: inTree("repo.contract.ts"),
      source: "export const repoContract = { list: oc.output(x) };",
      problems: [{ says: /`repo\.commands\.ts` does not exist/ }],
    },
    {
      title: "an empty reason",
      file: inTree("repo.commands.ts"),
      source: card('{ none: "window", because: " " }'),
      problems: [{ says: /gives no reason/ }],
    },
    {
      title: "an ask that does not say what for",
      file: inTree("repo.commands.ts"),
      source: card('{ command: "repo remove <repo>", effect: "ask" }'),
      problems: [{ says: /needs `asks`/ }],
    },
    {
      title: "a command another file already has",
      file: inTree("repo.commands.ts"),
      source: card('{ command: "task archive <repo>", effect: "read" }'),
      problems: [
        { says: /`task archive` is already the command of `task\.archive`/ },
      ],
    },
    {
      title: "a command two cards of one file have",
      file: inTree("repo.commands.ts"),
      source:
        'export const repoCommands = { list: { command: "repo list" }, all: [{ command: "repo all", options: { a: { help: "x" } } }, { command: "repo list" }] };',
      problems: [
        { says: /`repo list` is already the command of `repo\.list`/ },
      ],
    },
    {
      title: "a part of no command",
      file: inTree("repo.commands.ts"),
      source: card('{ partOf: "task destroy", effect: "read" }'),
      problems: [{ says: /`partOf: "task destroy"` names no command/ }],
    },
  ],
});
