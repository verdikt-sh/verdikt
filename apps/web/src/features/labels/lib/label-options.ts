import type { UsedLabel } from "@repo/sdk";
import {
  type Label,
  LABEL_REFUSALS,
  LABEL_SEPARATORS,
  labelIdentity,
  type LabelRead,
  labelText,
  readLabel,
  readLabelParts,
  sameLabel,
} from "@repo/sdk/label";

import { formatCounted, type Noun } from "~/lib/format";
import { messageOf } from "~/lib/messages";
import type { TakenKey } from "~/lib/new-task-labels";

export type LabelOption = {
  id: string;
  isNew: boolean;
  label: Label;
  checked: boolean;
  replaces: boolean;
  note: string | null;
};

export type LabelOptions = {
  options: readonly LabelOption[];
  left: number;
  refusal: string | null;
};

type OptionsAsk = {
  typed: string;
  used: readonly UsedLabel[];
  chosen: readonly Label[];
  taken?: readonly TakenKey[];
  order: readonly string[];
};

export const TASK: Noun = { one: "task", other: "tasks" };

const ROWS_AT_MOST = 50;

const NOTHING_ACTIVE = "nothing";

const ACCENTS = /\p{M}/gu;

const BLANKS = /\s+/gu;

const BETWEEN_PARTS = /[\s:=]+/u;

const KEY_THEN_VALUE = /^([^\s:=]+)\s+([^\s:=].*)$/u;

function folded(text: string): string {
  return text.normalize("NFD").replace(ACCENTS, "").toLowerCase();
}

function foldedKey(text: string): string {
  return folded(text.trim().replace(BLANKS, "-"));
}

function partsOf(typed: string): string[] {
  return folded(typed)
    .split(BETWEEN_PARTS)
    .filter((part) => part !== "");
}

function rankOf(
  label: Label,
  { typed, keyAsked }: { typed: string; keyAsked: string | null },
): number | null {
  if (keyAsked !== null && keyAsked !== folded(label.key)) {
    return null;
  }
  const parts = partsOf(typed);
  const text = folded(labelText(label));
  if (!parts.every((part) => text.includes(part))) {
    return null;
  }
  const last = parts.at(-1) ?? "";
  if (folded(label.value ?? label.key).startsWith(last)) {
    return 0;
  }
  return folded(label.key).startsWith(last) ? 1 : 2;
}

function everyLabel({ used, chosen }: OptionsAsk): Label[] {
  return [
    ...chosen,
    ...used
      .map(({ label }) => label)
      .filter((label) => !chosen.some((own) => sameLabel(own, label))),
  ];
}

function hasValues(key: string, ask: OptionsAsk): boolean {
  return everyLabel(ask).some(
    (label) => label.value !== null && folded(label.key) === foldedKey(key),
  );
}

function keyAskedIn(ask: OptionsAsk): string | null {
  const cut = ask.typed.search(LABEL_SEPARATORS);
  if (cut === -1) {
    return null;
  }
  const key = ask.typed.slice(0, cut);
  return ask.typed[cut] === "=" || hasValues(key, ask) ? foldedKey(key) : null;
}

function readTyped(ask: OptionsAsk): LabelRead {
  const [, key, value] = KEY_THEN_VALUE.exec(ask.typed.trim()) ?? [];
  return key !== undefined &&
    value !== undefined &&
    !ask.typed.includes("=") &&
    hasValues(key, ask)
    ? readLabelParts({ key, value })
    : readLabel(ask.typed);
}

function replacedBy(
  label: Label,
  { chosen }: Pick<OptionsAsk, "chosen">,
): Label | null {
  const own = chosen.find(({ key }) => key === label.key);
  return own === undefined || sameLabel(own, label) ? null : own;
}

function noteOf(label: Label, { used, chosen }: OptionsAsk): string | null {
  const replaced = replacedBy(label, { chosen });
  if (replaced !== null && replaced.value !== null) {
    return `replaces ${replaced.value}`;
  }
  const known = used.find((one) => sameLabel(one.label, label));
  return known === undefined ? null : formatCounted(known.tasks, TASK);
}

function newOptionOf(ask: OptionsAsk): {
  option: LabelOption | null;
  refusal: string | null;
} {
  const nothing = { option: null, refusal: null };
  if (ask.typed.trim() === "") {
    return nothing;
  }
  const read = readTyped(ask);
  if (read.kind === "refused") {
    return { option: null, refusal: LABEL_REFUSALS[read.reason] };
  }
  const { label } = read;
  const taken = ask.taken?.find(({ key }) => key === label.key);
  if (taken !== undefined) {
    return {
      option: null,
      refusal:
        taken.field === null
          ? messageOf("LABEL.SET_BY_FLOW", { key: label.key }).text
          : messageOf("LABEL.SET_BY_FIELD", {
              key: label.key,
              field: taken.field,
            }).text,
    };
  }
  if (
    everyLabel(ask).some((known) => sameLabel(known, label)) ||
    (label.value === null && hasValues(label.key, ask))
  ) {
    return nothing;
  }
  return {
    option: {
      id: `new:${labelText(label)}`,
      isNew: true,
      label,
      checked: false,
      replaces: replacedBy(label, ask) !== null,
      note: noteOf(label, ask),
    },
    refusal: null,
  };
}

function placeIn(order: readonly string[], label: Label): number {
  const at = order.indexOf(labelIdentity(label));
  return at === -1 ? order.length : at;
}

export function openingOrder(
  chosen: readonly Label[],
  used: readonly UsedLabel[],
): string[] {
  const offered = used
    .map(({ label }) => label)
    .filter((label) => !chosen.some((own) => sameLabel(own, label)));
  const replaces = (label: Label): boolean =>
    replacedBy(label, { chosen }) !== null;
  return [
    ...offered.filter((label) => !replaces(label)),
    ...offered.filter(replaces),
    ...chosen,
  ].map(labelIdentity);
}

export function firstToSet(
  options: readonly LabelOption[],
  typed: string,
): string {
  const first = options.find(
    ({ checked, replaces }) => !checked && (typed.trim() !== "" || !replaces),
  );
  return first?.id ?? NOTHING_ACTIVE;
}

export function labelOptions(ask: OptionsAsk): LabelOptions {
  const keyAsked = keyAskedIn(ask);
  const found = everyLabel(ask)
    .filter(({ key }) => ask.taken?.some((taken) => taken.key === key) !== true)
    .flatMap((label) => {
      const rank = rankOf(label, { typed: ask.typed, keyAsked });
      return rank === null
        ? []
        : [{ label, rank, place: placeIn(ask.order, label) }];
    })
    .toSorted((one, other) => one.rank - other.rank || one.place - other.place);
  const isChosen = (label: Label): boolean =>
    ask.chosen.some((own) => sameLabel(own, label));
  const toSet = found.filter(({ label }) => !isChosen(label));
  const ticked = found.filter(({ label }) => isChosen(label));
  const shown = toSet.slice(0, ROWS_AT_MOST);
  const optionOf = ({ label }: { label: Label }): LabelOption => ({
    id: labelIdentity(label),
    isNew: false,
    label,
    checked: isChosen(label),
    replaces: replacedBy(label, ask) !== null,
    note: noteOf(label, ask),
  });
  const { option, refusal } = newOptionOf(ask);
  return {
    options: [
      ...shown.map(optionOf),
      ...(option === null ? [] : [option]),
      ...ticked.map(optionOf),
    ],
    left: toSet.length - shown.length,
    refusal: found.length === 0 ? refusal : null,
  };
}
