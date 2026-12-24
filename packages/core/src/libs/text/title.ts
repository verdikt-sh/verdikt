const TITLE_LENGTH = 120;

const ELLIPSIS = "…";

export function titleOf(prompt: string, reserved = 0): string {
  const firstLine = prompt.split("\n").find((line) => line.trim() !== "");
  const letters = Array.from((firstLine ?? "").trim());
  const longest = TITLE_LENGTH - reserved;
  if (letters.length <= longest) {
    return letters.join("");
  }
  const cut = letters.slice(0, longest - ELLIPSIS.length).join("");
  const next = letters[longest - ELLIPSIS.length] ?? "";
  const whole = /\s/u.test(next) ? cut : cut.replace(/\S+$/u, "");
  const kept = (whole.length < longest / 2 ? cut : whole)
    .trimEnd()
    .replace(/[,;:.\-–—]+$/u, "");
  return `${kept}${ELLIPSIS}`;
}
