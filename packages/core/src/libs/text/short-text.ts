const ELLIPSIS = "…";
const WORD_CUT_SPAN = 40;
const HALF_CHARACTER = /[\uD800-\uDBFF]$/u;

export function onOneLine(text: string): string {
  return text.replaceAll(/\s+/gu, " ").trim();
}

export function cutOnWord(text: string, limit: number): string {
  if (text.length <= limit) {
    return text;
  }
  const room = limit - ELLIPSIS.length;
  const space = text.lastIndexOf(" ", room);
  const cut = space > room - WORD_CUT_SPAN ? space : room;
  return `${text.slice(0, cut).replace(HALF_CHARACTER, "").trimEnd()}${ELLIPSIS}`;
}
