export const WRITTEN_WITH_MAX = 40;

const FIRST_PRINTABLE = 32;
const DELETE = 127;
const LAST_CONTROL = 159;
const HIDDEN = /[\u00AD\u061C\u200B-\u200F\u2028-\u202E\u2060-\u206F\uFEFF]/u;

function isShown(letter: string): boolean {
  const code = letter.codePointAt(0) ?? 0;
  return (
    code >= FIRST_PRINTABLE &&
    (code < DELETE || code > LAST_CONTROL) &&
    !HIDDEN.test(letter)
  );
}

export function writtenWithOf(name: string | null | undefined): string | null {
  const shown = [...(name ?? "")]
    .filter(isShown)
    .slice(0, WRITTEN_WITH_MAX)
    .join("")
    .trim();
  return shown === "" ? null : shown;
}
