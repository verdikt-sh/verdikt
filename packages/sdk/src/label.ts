export const LABEL_KEY_MAX = 40;

export const LABEL_VALUE_MAX = 80;

const RESERVED_LABEL_PREFIX = "verdikt.";

export interface Label {
  key: string;
  value: string | null;
}

export type FlowLabelValue =
  | { kind: "text"; text: string | null }
  | { kind: "input"; name: string }
  | { kind: "output"; step: string; key: string };

export interface FlowLabel {
  key: string;
  value: FlowLabelValue;
}

export interface FilledLabels {
  labels: Label[];
  refused: { key: string; reason: LabelRefusal }[];
}

export const LABEL_ORIGINS = ["hand", "flow", "step", "agent"] as const;

export type LabelOrigin = (typeof LABEL_ORIGINS)[number];

export const LABEL_REFUSALS = {
  "no-key": "Type a name first.",
  "key-start": "A key starts with a letter.",
  "key-characters": "A key takes letters, digits, -, _ and .",
  "key-too-long": `A key has ${String(LABEL_KEY_MAX)} characters at most.`,
  "key-reserved": `Keys that start with ${RESERVED_LABEL_PREFIX} are kept for Verdikt.`,
  "no-value": "Type a value, or keep only the name.",
  "value-lines": "A value is one line.",
  "value-characters": "A value takes no invisible character.",
  "value-too-long": `A value has ${String(LABEL_VALUE_MAX)} characters at most.`,
} as const;

export type LabelRefusal = keyof typeof LABEL_REFUSALS;

export type LabelRead =
  | { kind: "label"; label: Label }
  | { kind: "refused"; reason: LabelRefusal };

export const LABEL_SEPARATORS = /[:=]/u;

const KEY_START = /^\p{L}/u;

const KEY = /^\p{L}[\p{L}\p{M}\p{N}_.-]*$/u;

const LINE_BREAK = /[\n\v\f\r\u0085\u2028\u2029]/u;

const INVISIBLE = /[\p{Cc}\p{Cf}\p{Cs}]/u;

const BLANKS = /[\t\p{Zs}]+/gu;

function refusedAs(reason: LabelRefusal): LabelRead {
  return { kind: "refused", reason };
}

function keyRefusal(key: string): LabelRefusal | null {
  if (key === "") {
    return "no-key";
  }
  if (!KEY_START.test(key)) {
    return "key-start";
  }
  if (!KEY.test(key)) {
    return "key-characters";
  }
  if (key.length > LABEL_KEY_MAX) {
    return "key-too-long";
  }
  return key.startsWith(RESERVED_LABEL_PREFIX) ? "key-reserved" : null;
}

function valueRefusal(value: string): LabelRefusal | null {
  if (value === "") {
    return "no-value";
  }
  if (LINE_BREAK.test(value)) {
    return "value-lines";
  }
  if (INVISIBLE.test(value)) {
    return "value-characters";
  }
  return value.length > LABEL_VALUE_MAX ? "value-too-long" : null;
}

export function readLabelParts({ key, value }: Label): LabelRead {
  const read = key.trim().replace(BLANKS, "-").toLowerCase().normalize("NFC");
  const refusedKey = keyRefusal(read);
  if (refusedKey !== null) {
    return refusedAs(refusedKey);
  }
  if (value === null) {
    return { kind: "label", label: { key: read, value: null } };
  }
  const kept = value.trim().replace(BLANKS, " ").normalize("NFC");
  const refusedValue = valueRefusal(kept);
  return refusedValue === null
    ? { kind: "label", label: { key: read, value: kept } }
    : refusedAs(refusedValue);
}

export function readLabel(text: string): LabelRead {
  const cut = text.search(LABEL_SEPARATORS);
  return cut === -1
    ? readLabelParts({ key: text, value: null })
    : readLabelParts({ key: text.slice(0, cut), value: text.slice(cut + 1) });
}

export function labelText({ key, value }: Label): string {
  return value === null ? key : `${key}=${value}`;
}

export function labelIdentity(label: Label): string {
  return labelText(label).toLowerCase();
}

export function sameLabel(one: Label, other: Label): boolean {
  return labelIdentity(one) === labelIdentity(other);
}

export function filledLabels(
  templates: readonly FlowLabel[],
  values: Readonly<Record<string, string>>,
): FilledLabels {
  const filled: FilledLabels = { labels: [], refused: [] };
  for (const { key, value } of templates) {
    if (value.kind === "output") {
      continue;
    }
    const text =
      value.kind === "text" ? value.text : (values[value.name] ?? "").trim();
    if (value.kind === "input" && text === "") {
      continue;
    }
    const read = readLabelParts({ key, value: text });
    if (read.kind === "label") {
      filled.labels.push(read.label);
    } else {
      filled.refused.push({ key, reason: read.reason });
    }
  }
  return filled;
}
