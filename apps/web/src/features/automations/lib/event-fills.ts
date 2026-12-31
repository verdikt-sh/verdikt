import type { FlowEntry, FlowInput, TriggerTool } from "@repo/sdk";

import { LAUNCH_TEXT } from "~/features/automations/stores/automation-drafts";
import { capitalized } from "~/lib/capitalized";
import { defaultOf } from "~/lib/flow-input";

export type EventField = { name: string; label: string };

export type EventFills = Readonly<Record<string, string | null>>;

type FilledFlow = Pick<FlowEntry, "launchAsk" | "inputs">;

const TITLE = "title";

const TAKES_WORDS: ReadonlySet<string> = new Set(["text", "prompt"]);

export function eventFieldsOf({
  fields,
  saysWhoActed,
}: Pick<TriggerTool, "fields" | "saysWhoActed">): EventField[] {
  return [
    { name: TITLE, label: "Title" },
    ...fields.map(({ name }) => ({
      name,
      label: capitalized(name.replace(/[-_]+/gu, " ")),
    })),
    ...(saysWhoActed ? [{ name: "by", label: "Who did it" }] : []),
    { name: "at", label: "When" },
    { name: "id", label: "Id of the event" },
  ];
}

export function canFill({
  secret,
  types,
}: Pick<FlowInput, "secret" | "types">): boolean {
  return !secret && !types.includes("skill");
}

export function isFilled(fills: EventFills, name: string): boolean {
  return (fills[name] ?? null) !== null;
}

export function fillsAskedBy(
  { launchAsk, inputs }: FilledFlow,
  fills: EventFills,
): EventFills {
  const asked = new Set(
    launchAsk === "text"
      ? [LAUNCH_TEXT]
      : inputs.filter(canFill).map(({ name }) => name),
  );
  return Object.fromEntries(
    Object.entries(fills).filter(([name]) => asked.has(name)),
  );
}

function plain(name: string): string {
  return name.replace(/[-_\s]+/gu, "").toLowerCase();
}

function takesTitle(input: FlowInput): boolean {
  return (
    canFill(input) &&
    defaultOf(input) === null &&
    input.types.some((type) => TAKES_WORDS.has(type))
  );
}

export function defaultFillsOf(
  { launchAsk, inputs }: FilledFlow,
  fields: readonly EventField[],
): EventFills {
  if (launchAsk === "text") {
    return { [LAUNCH_TEXT]: TITLE };
  }
  const named = Object.fromEntries(
    inputs.filter(canFill).flatMap(({ name }) => {
      const field = fields.find((one) => plain(one.name) === plain(name));
      return field === undefined ? [] : [[name, field.name]];
    }),
  );
  if (Object.values(named).includes(TITLE)) {
    return named;
  }
  const first = inputs.find(
    (input) => !(input.name in named) && takesTitle(input),
  );
  return first === undefined ? named : { ...named, [first.name]: TITLE };
}
