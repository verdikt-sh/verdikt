import { laidOut } from "@repo/host/command/command-layout";
import { printable } from "@repo/host/command/command-text";
import { COMMAND_TREE } from "@repo/host/command/command-tree";

export const COMMAND_NAME = "verdikt";

export interface CommandErrorInput {
  readonly code: string;
  readonly message: string;
  readonly help: string | null;
  readonly data?: unknown;
}

export interface CommandVoice {
  readonly json: boolean;
  readonly name: string;
  readonly width: number | null;
}

const LINES_AT_MOST = 12;
const COMMAND_WORDS = 2;
const HINT = /(^|: |, then |such as )verdikt(?= [a-z<])/gmu;
const NEVER_RAW =
  /[\u007F-\u009F\u061C\u200E\u200F\u2028\u2029\u202A-\u202E\u2066-\u2069]/gu;
const HEX = 16;
const CODE_LETTERS = 4;
const BEFORE_COMMAND: ReadonlySet<string> = new Set(["--json", "--yes"]);

function escaped(letter: string): string {
  return String.raw`\u${letter.charCodeAt(0).toString(HEX).padStart(CODE_LETTERS, "0")}`;
}

export function commandFirst(argv: readonly string[]): readonly string[] {
  const words = [...argv];
  const early: string[] = [];
  for (const at of [0, 1]) {
    while (BEFORE_COMMAND.has(words[at] ?? "")) {
      early.push(...words.splice(at, 1));
    }
  }
  const end = COMMAND_TREE.passesWords(words)
    ? COMMAND_WORDS
    : words.indexOf("--");
  words.splice(end === -1 ? words.length : end, 0, ...early);
  return words;
}

export function asksJson(argv: readonly string[]): boolean {
  const own = COMMAND_TREE.ownWords(argv);
  const end = own.indexOf("--");
  return (end === -1 ? own : own.slice(0, end)).includes("--json");
}

export function jsonText(data: unknown): string {
  return JSON.stringify(data ?? null).replaceAll(NEVER_RAW, escaped);
}

export function calledBy(text: string, name: string): string {
  return name === COMMAND_NAME
    ? text
    : text.replaceAll(HINT, (_, before: string) => `${before}${name}`);
}

export function drawnText(
  text: string,
  { name, width }: Pick<CommandVoice, "name" | "width">,
): string {
  return printable(laidOut(calledBy(text, name), width));
}

export function errorData(
  { code, message, help, data }: CommandErrorInput,
  { name }: Pick<CommandVoice, "name">,
): { error: CommandErrorInput } {
  return {
    error: {
      code,
      message: calledBy(message, name),
      help: help === null ? null : calledBy(help, name),
      ...(data === undefined ? {} : { data }),
    },
  };
}

export function errorText(
  { code, message, help, data }: CommandErrorInput,
  voice: CommandVoice,
): string {
  if (voice.json) {
    return jsonText(errorData({ code, message, help, data }, voice));
  }
  const hint =
    help === null ? [] : [help.startsWith("verdikt ") ? `Try: ${help}` : help];
  return drawnText(
    [...message.split("\n").slice(0, LINES_AT_MOST), ...hint].join("\n"),
    voice,
  );
}

export interface CommandNoteInput {
  readonly text: string;
  readonly data?: unknown;
}

export function noteText(
  { text, data }: CommandNoteInput,
  voice: CommandVoice,
): string {
  return voice.json
    ? jsonText({
        note: {
          message: calledBy(text, voice.name),
          ...(data === undefined ? {} : { data }),
        },
      })
    : drawnText(text, voice);
}
