import { neutralisePasteControls } from "~/lib/paste-controls";

const TAB = "\t";
const FIRST_PRINTABLE = 0x20;
const DELETE = 0x7f;
const LAST_C1_CONTROL = 0x9f;
const HEX = 16;

const CONTROL_NAMES: Record<number, string> = {
  0x00: "NUL",
  0x03: "ETX",
  0x04: "EOT",
  0x08: "BS",
  0x0a: "LF",
  0x0d: "CR",
  0x1b: "ESC",
  0x7f: "DEL",
};

const LINE_ENDS = new Set(["CR", "LF"]);

type ControlPart = { control: string; breaks: boolean };

export type PastePart = { text: string } | ControlPart;

type PreparedPaste = { text: string; safe: boolean; shown: PastePart[] };

export function preparePaste(
  raw: string,
  mode: { bracketed: boolean },
): PreparedPaste {
  const text = neutralisePasteControls(raw);
  const shown = partsOf(raw);
  return {
    text,
    safe: mode.bracketed || !shown.some(isControl),
    shown,
  };
}

export function isControl(part: PastePart): part is ControlPart {
  return "control" in part;
}

function partsOf(raw: string): PastePart[] {
  const parts: PastePart[] = [];
  let run = "";
  for (const char of raw) {
    const name = controlName(char);
    if (name === undefined) {
      run += char;
      continue;
    }
    if (run !== "") {
      parts.push({ text: run });
      run = "";
    }
    const last = parts.at(-1);
    if (
      name === "LF" &&
      last !== undefined &&
      isControl(last) &&
      last.control === "CR"
    ) {
      last.breaks = false;
    }
    parts.push({ control: name, breaks: LINE_ENDS.has(name) });
  }
  if (run !== "") {
    parts.push({ text: run });
  }
  return parts;
}

function controlName(char: string): string | undefined {
  if (char === TAB) {
    return undefined;
  }
  const code = char.codePointAt(0) ?? 0;
  if (code >= FIRST_PRINTABLE && (code < DELETE || code > LAST_C1_CONTROL)) {
    return undefined;
  }
  return (
    CONTROL_NAMES[code] ??
    `0x${code.toString(HEX).toUpperCase().padStart(2, "0")}`
  );
}
