import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import {
  exportedConstInits,
  locateContractFile,
  locateInSdkSource,
  readPropertyKey,
} from "./sdk-file.js";

const commandsEnding = ".commands.ts";
const token =
  /"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|`[^`]*`|\/\/[^\n]*|[\w-]+|[{}[\](),:]/g;
const quoted = /^["']/;

export const procedureHasACommand = {
  id: "procedure-has-a-command",
  meta: {
    type: "problem",
    docs: {
      description:
        "Give every procedure of a *.contract.ts a card in the *.commands.ts beside it, which names its command or says why it has none, and keep each card whole: a reason with words, what an `ask` asks for, a `partOf` that names a command, and a command no other card has.",
    },
    schema: [],
    messages: {
      noTable:
        "`{{table}}` does not exist, so none of the procedures of `{{contract}}` can be done from the command line, by a person or by an agent. Everything the app does has a command: write the file, with one card per procedure, and add it to `commands.ts` (ADR-0310).",
      noCard:
        '`{{key}}` has no card in `{{table}}`, so it cannot be done from the command line. Add `{{key}}: { command: "<noun> <verb>", help: "…", effect: "read" | "act" | "ask", example: "verdikt …" }`, or `{ partOf: "<command>", effect: … }` when another command calls it, or `{ none: "window" | "plumbing", because: "…" }` when only the page needs it (ADR-0310).',
      emptyReason:
        "This card gives no reason. A procedure without a command is an exception a reader must be able to judge: say in `because` what makes it useless outside the window.",
      asksNothing:
        '`effect: "ask"` needs `asks`: `"cannot-undo"`, `"widens-rights"` or `"answers-for-person"`. The question the user reads, and whether a person at a terminal must confirm, both come from it.',
      takenCommand:
        '`{{name}}` is already the command of `{{place}}`, so a person who types it reaches only one of the two. Give this card a command of its own, or make it `{ partOf: "{{name}}", effect: … }` when that command calls it.',
      danglingPart:
        '`partOf: "{{name}}"` names no command of `packages/sdk/src/*.commands.ts`, so nothing calls this procedure. Name the command that does, without its `<arguments>`.',
    },
  },
  create(context) {
    const contract = locateContractFile(context.filename);
    if (contract !== null)
      return {
        Program(program) {
          inspectContract(context, program, contract);
        },
      };
    const place = locateInSdkSource(context.filename);
    if (!place?.fileName.endsWith(commandsEnding)) return {};
    const known = new Map();
    return {
      ObjectExpression(node) {
        inspectCard(context, node, () => {
          const { text } = context.sourceCode;
          const commands =
            known.get(text) ??
            commandsIn(place.sourceDirectory, {
              fileName: place.fileName,
              text,
            });
          known.set(text, commands);
          return commands;
        });
      },
    };
  },
};

function inspectContract(context, program, contract) {
  const { sourceDirectory, moduleName, camelName, fileName } = contract;
  const table = `${moduleName}${commandsEnding}`;
  const path = join(sourceDirectory, table);
  const procedures = exportedConstInits(program).find(
    ({ name }) => name === `${camelName}Contract`,
  )?.init;
  if (procedures?.type !== "ObjectExpression") return;
  if (!existsSync(path)) {
    context.report({
      node: program,
      messageId: "noTable",
      data: { table, contract: fileName },
    });
    return;
  }
  const cards = readFileSync(path, "utf8");
  for (const property of procedures.properties) {
    if (property.type !== "Property") continue;
    const key = readPropertyKey(property);
    if (key === null || hasKey(cards, key)) continue;
    context.report({
      node: property.key,
      messageId: "noCard",
      data: { key, table },
    });
  }
}

function hasKey(text, key) {
  return new RegExp(`(^|[\\s,{])["']?${key}["']?\\s*:`).test(text);
}

function inspectCard(context, node, commandsOf) {
  const fields = new Map(
    node.properties
      .filter((property) => property.type === "Property")
      .map((property) => [readPropertyKey(property), property.value]),
  );
  const because = fields.get("because");
  if (isText(because) && because.value.trim() === "")
    context.report({ node: because, messageId: "emptyReason" });
  const effect = fields.get("effect");
  if (isText(effect) && effect.value === "ask" && !fields.has("asks"))
    context.report({ node: effect, messageId: "asksNothing" });
  const command = fields.get("command");
  if (isText(command)) {
    const name = nameOf(command.value);
    const first = commandsOf().find(
      ({ name: taken, at }) =>
        taken === name && (at === null || at < command.range[0]),
    );
    if (first !== undefined)
      context.report({
        node: command,
        messageId: "takenCommand",
        data: { name, place: first.place },
      });
  }
  const part = fields.get("partOf");
  if (isText(part) && !commandsOf().some(({ name }) => name === part.value))
    context.report({
      node: part,
      messageId: "danglingPart",
      data: { name: part.value },
    });
}

function isText(node) {
  return node?.type === "Literal" && typeof node.value === "string";
}

function nameOf(command) {
  return command.replace(/\s*[<[].*$/, "");
}

function commandsIn(directory, own) {
  const names = existsSync(directory) ? readdirSync(directory) : [];
  return [...new Set([...names, own.fileName])]
    .filter((file) => file.endsWith(commandsEnding))
    .toSorted((one, other) => one.localeCompare(other))
    .flatMap((file) =>
      file === own.fileName
        ? commandsOfFile(file, own.text)
        : commandsOfFile(file, readFileSync(join(directory, file), "utf8")).map(
            (command) => ({ ...command, at: null }),
          ),
    );
}

function commandsOfFile(file, text) {
  const table = file
    .slice(0, -commandsEnding.length)
    .replace(/-(\w)/g, (_, letter) => letter.toUpperCase());
  const found = [];
  const open = [];
  let key = "";
  let last = "";
  for (const { 0: word, index } of text.matchAll(token)) {
    if (word === ":") {
      key = last;
      continue;
    }
    if (word === "{" || word === "[" || word === "(") open.push(key);
    else if (word === "}" || word === "]" || word === ")") open.pop();
    else if (key === "command" && quoted.test(word))
      found.push({
        name: nameOf(word.slice(1, -1)),
        place: `${table}.${open[1] ?? ""}`,
        at: index,
      });
    key = "";
    last = word.replace(/^["']|["']$/g, "");
  }
  return found;
}
