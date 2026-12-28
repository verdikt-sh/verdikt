import type {
  CallAnswer,
  CommandOutput,
  PlannedCall,
} from "@repo/host/command/command-plan";
import {
  anyText,
  printable,
  quoted,
  shellWord,
} from "@repo/host/command/command-text";
import type { CommandEntry } from "@repo/host/command/command-tree";
import { shortIdOf } from "@repo/host/command/object-names";
import type { ProcedureEffect } from "@repo/sdk/commands";

const PLACEHOLDER = /<[^>]+>/u;
const LAST_NOUN = /(?<= the )[a-z]+$/u;
const UNDONE_AT_MOST = 10;

function quotedTitles({ about }: PlannedCall): string[] {
  return about.title === null
    ? []
    : [about.title, ...(about.others ?? [])].map(quoted);
}

function named(call: PlannedCall): string[] {
  const id = call.about.id ?? null;
  const short = id === null ? null : shortIdOf(id);
  const [title = "", ...others] = quotedTitles(call);
  const said = [title, short === id ? "" : `(${short ?? ""})`]
    .filter((part) => part !== "")
    .join(" ");
  return [said, ...others];
}

function once(titles: readonly string[]): string[] {
  return [...new Set(titles)].filter((title) => title !== "");
}

export function titlesOf(calls: readonly PlannedCall[]): string[] {
  return once(calls.flatMap(named));
}

function undoLines(
  { card }: CommandEntry,
  calls: readonly PlannedCall[],
): string[] {
  const undo = card.undo ?? null;
  if (undo === null) {
    return [];
  }
  if (!PLACEHOLDER.test(undo)) {
    return [`Undo: verdikt ${undo}`];
  }
  return calls
    .flatMap(({ about }) => about.id ?? [])
    .slice(0, UNDONE_AT_MOST)
    .map(
      (id) =>
        `Undo: verdikt ${undo.replace(PLACEHOLDER, shellWord(shortIdOf(id)))}`,
    );
}

export function doneText(
  entry: CommandEntry,
  calls: readonly PlannedCall[],
): string {
  const done = (entry.card.done ?? "Done").replace(/\.$/u, "");
  const undo = undoLines(entry, calls);
  const said = `${[done, titlesOf(calls).join(", ")].filter((part) => part !== "").join(" ")}.`;
  return undo.length === 1
    ? `${said} ${undo[0] ?? ""}`
    : [said, ...undo].join("\n");
}

export function previewText(
  entry: CommandEntry,
  calls: readonly PlannedCall[],
): string {
  const titles = titlesOf(calls).join(", ");
  return `Would run "${entry.name}"${titles === "" ? "" : ` on ${titles}`}. Nothing was done.`;
}

export function previewData(
  { name }: CommandEntry,
  calls: readonly PlannedCall[],
): unknown {
  return {
    command: name,
    wouldRun: calls
      .filter(({ about }) => about.title !== null)
      .map(({ about: { id = null, title, detail = null } }) => ({
        id,
        title,
        detail,
      })),
  };
}

export function outputOf(
  entry: CommandEntry,
  {
    calls,
    answers,
  }: {
    calls: readonly PlannedCall[];
    answers: readonly CallAnswer[];
  },
): CommandOutput {
  const outputs = answers.map(({ output }): unknown => output);
  const data = outputs.length === 1 ? outputs[0] : outputs;
  if (entry.card.effect === "read") {
    return { data, text: anyText(data) };
  }
  const told = outputs.some((output) => output !== null)
    ? data
    : {
        done: calls.map(({ about }) => ({
          id: about.id ?? null,
          title: about.title,
        })),
      };
  return { data: told, text: doneText(entry, calls) };
}

interface AskedCall {
  readonly call: PlannedCall;
  readonly effect: ProcedureEffect;
  readonly reasons: readonly string[];
}

function askedOf({ call, effect }: AskedCall): string | null {
  return call.about.question ?? effect.question ?? null;
}

export function lastingOf(
  asking: readonly Pick<AskedCall, "effect">[],
): string | null {
  return (
    asking.find(({ effect }) => effect.lasting !== undefined)?.effect.lasting ??
    null
  );
}

export function questionWords(asking: readonly AskedCall[]): {
  action: string;
  subjects: string[];
  details: string[];
} {
  const [first] = asking;
  const wanted = first === undefined ? null : askedOf(first);
  const action = wanted ?? "act on";
  const same = asking.filter((one) => askedOf(one) === wanted);
  const others = asking.filter((one) => askedOf(one) !== wanted);
  const subjects = once(same.flatMap(({ call }) => quotedTitles(call)));
  return {
    action: subjects.length > 1 ? action.replace(LAST_NOUN, "$&s") : action,
    subjects,
    details: [
      ...once(asking.flatMap(({ reasons }) => reasons)).map((reason) =>
        printable(reason),
      ),
      ...asking.flatMap(({ call }) => {
        const { detail } = call.about;
        return detail === undefined || detail === null
          ? []
          : [printable(detail)];
      }),
      ...others.flatMap((one) => {
        const titles = titlesOf([one.call]);
        const asked = askedOf(one);
        return asked === null || titles.length === 0
          ? []
          : [[asked, ...titles].join(" ")];
      }),
    ].filter((line) => line.trim() !== ""),
  };
}
