export const ESCAPE_TAIL_MAX_CHARS = 4096;

const ESC = 0x1b;
const BEL = 0x07;
const CANCEL = 0x18;
const SUBSTITUTE = 0x1a;
const C0_LAST = 0x1f;
const DELETE = 0x7f;
const INTERMEDIATES = { first: 0x20, last: 0x2f };
const FINALS = { first: 0x40, last: 0x7e };

const C1 = { first: 0x80, last: 0x9f };
const C1_CSI = 0x9b;
const C1_OSC = 0x9d;
const C1_STRINGS = new Set([0x90, 0x98, C1_OSC, 0x9e, 0x9f]);
const ESC_CSI = "[";
const ESC_OSC = "]";
const ESC_STRINGS = new Set([ESC_OSC, "P", "X", "^", "_"]);

type Opening = { start: number; body: number } & (
  | { kind: "csi" }
  | { kind: "string"; endsOnBell: boolean }
  | { kind: "escape" }
);

function isIntroducer(code: number): boolean {
  return code === ESC || code === C1_CSI || C1_STRINGS.has(code);
}

function isRunInside(code: number): boolean {
  return (
    code === DELETE ||
    (code <= C0_LAST && code !== ESC && code !== CANCEL && code !== SUBSTITUTE)
  );
}

function withoutRunInside(text: string): string {
  return [...text].filter((char) => !isRunInside(char.charCodeAt(0))).join("");
}

function lastIntroducer(text: string, before: number): number {
  for (let index = before - 1; index >= 0; index -= 1) {
    if (isIntroducer(text.charCodeAt(index))) {
      return index;
    }
  }
  return -1;
}

function openingAt(text: string, start: number): Opening {
  const code = text.charCodeAt(start);
  if (code === C1_CSI) {
    return { start, kind: "csi", body: start + 1 };
  }
  if (code !== ESC) {
    return {
      start,
      kind: "string",
      body: start + 1,
      endsOnBell: code === C1_OSC,
    };
  }
  let opener = start + 1;
  while (opener < text.length && isRunInside(text.charCodeAt(opener))) {
    opener += 1;
  }
  const next = text.charAt(opener);
  if (next === ESC_CSI) {
    return { start, kind: "csi", body: opener + 1 };
  }
  if (ESC_STRINGS.has(next)) {
    return {
      start,
      kind: "string",
      body: opener + 1,
      endsOnBell: next === ESC_OSC,
    };
  }
  return { start, kind: "escape", body: start + 1 };
}

function inRange(
  code: number,
  { first, last }: { first: number; last: number },
): boolean {
  return code >= first && code <= last;
}

function isComplete(text: string, opening: Opening): boolean {
  if (opening.kind === "escape") {
    let index = opening.body;
    while (
      index < text.length &&
      (inRange(text.charCodeAt(index), INTERMEDIATES) ||
        isRunInside(text.charCodeAt(index)))
    ) {
      index += 1;
    }
    return index < text.length;
  }
  for (let index = opening.body; index < text.length; index += 1) {
    const code = text.charCodeAt(index);
    const ends =
      opening.kind === "csi"
        ? inRange(code, FINALS) || code >= C1.first
        : inRange(code, C1) || (code === BEL && opening.endsOnBell);
    if (ends || code === CANCEL || code === SUBSTITUTE) {
      return true;
    }
  }
  return false;
}

function openStringBefore(text: string, escape: number): number {
  const start = lastIntroducer(text, escape);
  if (start === -1) {
    return escape;
  }
  const opening = openingAt(text, start);
  if (opening.kind !== "string") {
    return escape;
  }
  const payload = text.slice(0, escape);
  return isComplete(payload, opening) ? escape : start;
}

function bounded(text: string, start: number): string {
  const { kind, body } = openingAt(text, start);
  const opener = body === start + 1 ? "" : text.charAt(body - 1);
  const introducer = `${text.charAt(start)}${opener}`;
  const rest = text.slice(body);
  const tail = `${introducer}${kind === "string" ? rest : withoutRunInside(rest)}`;
  if (tail.length <= ESCAPE_TAIL_MAX_CHARS) {
    return tail;
  }
  return text.endsWith("\u001B") ? `${introducer}\u001B` : introducer;
}

export function escapeTail(text: string): string {
  const last = lastIntroducer(text, text.length);
  if (last === -1) {
    return "";
  }
  if (last === text.length - 1 && text.charCodeAt(last) === ESC) {
    return bounded(text, openStringBefore(text, last));
  }
  return isComplete(text, openingAt(text, last)) ? "" : bounded(text, last);
}
