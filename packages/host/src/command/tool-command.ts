import type { CommandDoor } from "@repo/host/command/command-door";
import {
  COMMAND_EXIT,
  type CommandExit,
  isCommandExit,
} from "@repo/host/command/command-exit";
import type { CommandSeat } from "@repo/host/command/command-limits";
import { CommandRefusal } from "@repo/host/command/command-refusal";
import { printable } from "@repo/host/command/command-text";
import { COMMAND_TREE } from "@repo/host/command/command-tree";
import {
  type CommandVoice,
  errorText,
  jsonText,
} from "@repo/host/command/command-voice";

const NAMING: ReadonlySet<string> = new Set(["show", "run", "wait"]);
const ANSWERED: ReadonlySet<string> = new Set([
  ...NAMING,
  "list",
  "check",
  "guide",
]);
const FOLLOWING: ReadonlySet<string> = new Set(["run", "wait"]);

export function toolWordsOf(argv: readonly string[]): readonly string[] | null {
  const [noun, verb = ""] = argv;
  if (noun !== "tool" || !ANSWERED.has(verb)) {
    return null;
  }
  const own = COMMAND_TREE.ownWords(argv);
  const said = own.slice(2).filter((word) => word !== "--json");
  return said.some((word) => word.startsWith("-")) ||
    (NAMING.has(verb) && said.length === 0)
    ? null
    : [verb, ...said, ...argv.slice(own.length)];
}

export async function answeredByTools(
  words: readonly string[],
  {
    door,
    seat,
    voice,
  }: { door: CommandDoor; seat: CommandSeat; voice: CommandVoice },
): Promise<CommandExit> {
  if (FOLLOWING.has(words[0] ?? "")) {
    seat.waits();
  }
  const reply =
    (await door.tool?.({ words: [...words], left: door.signal })) ?? null;
  if (reply === null) {
    throw new CommandRefusal({
      code: "COMMAND.TOOLS_CLOSED",
      message: "Tools cannot be run from here.",
    });
  }
  const { code, out, err } = reply;
  if (out !== "") {
    door.send({
      kind: "out",
      text: voice.json ? jsonText({ text: out }) : printable(out),
    });
  }
  if (err !== "") {
    door.send({
      kind: "err",
      text: voice.json
        ? errorText({ code: "COMMAND.TOOL", message: err, help: null }, voice)
        : printable(err),
    });
  }
  return isCommandExit(code) ? code : COMMAND_EXIT.refused;
}
