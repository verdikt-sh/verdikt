import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";

import {
  effectWords,
  optionRowsOf,
} from "../../packages/host/src/command/command-help.ts";
import { COMMAND_TREE } from "../../packages/host/src/command/command-tree.ts";
import { usageOf } from "../../packages/host/src/command/command-usage.ts";
import {
  COMMAND_NOUNS,
  everyPlacedCard,
} from "../../packages/sdk/src/commands.ts";
import { commandsPage } from "./commands-page.mts";

const RULE = "commands";
const PAGE = "docs/commands.md";
const EFFECTS: ReadonlyMap<string, string> = new Map([
  ["reads", "Reads"],
  ["acts", "Acts"],
  ["asks the user", "Asks first"],
  ["acts, may ask the user", "Acts, may ask first"],
]);

function formatted(text: string): string {
  const { status, stdout, stderr } = spawnSync(
    "oxfmt",
    [`--stdin-filepath=${PAGE}`],
    { input: text, encoding: "utf8" },
  );
  if (status !== 0) {
    throw new Error(`oxfmt could not format ${PAGE}: ${stderr}`);
  }
  return stdout;
}

function pageOfTheCards(): string {
  return formatted(
    commandsPage({
      groups: COMMAND_NOUNS.map(({ nouns }) => nouns),
      commands: COMMAND_TREE.entries.map(({ noun, card }) => ({
        noun,
        command: usageOf(card),
        help: card.help,
        effect: EFFECTS.get(effectWords(card)) ?? effectWords(card),
        examples: [...new Set([card.example, ...(card.examples ?? [])])],
        undo: card.undo ?? null,
        options: optionRowsOf(card),
      })),
      screens: everyPlacedCard().flatMap(({ table, key, card }) =>
        "none" in card
          ? [
              {
                name: table === "electronBridge" ? key : `${table}.${key}`,
                because: card.because,
              },
            ]
          : [],
      ),
    }),
  );
}

const page = pageOfTheCards();
if (process.argv.includes("--write")) {
  writeFileSync(PAGE, page);
  console.log(`${RULE}: ${PAGE} written`);
} else if (existsSync(PAGE) && readFileSync(PAGE, "utf8") === page) {
  console.log(`${RULE}: ${PAGE} says what the cards say`);
} else {
  console.error(
    `${RULE}: ${PAGE} does not say what the cards in packages/sdk/src/*.commands.ts say. Write it again with: pnpm commands:write`,
  );
  process.exitCode = 1;
}
