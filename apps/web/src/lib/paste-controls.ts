const ESCAPE = "\u001B";
const EIGHT_BIT_CSI = "\u009B";
const VISIBLE_ESCAPE = "␛";

export function neutralisePasteControls(text: string): string {
  return text
    .replaceAll(ESCAPE, VISIBLE_ESCAPE)
    .replaceAll(EIGHT_BIT_CSI, VISIBLE_ESCAPE);
}
