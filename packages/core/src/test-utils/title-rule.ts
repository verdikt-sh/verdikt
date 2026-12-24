const LONGEST = 120;
const MARK = "…";
const SPACE = /\s/u;
const LOOSE_END = /[,;:.–—-]+$/u;

export function titleRule(written: string): string {
  const line = written.split("\n").find((one) => one.trim() !== "") ?? "";
  const letters = [...line.trim()];
  if (letters.length <= LONGEST) return letters.join("");
  const room = letters.slice(0, LONGEST - 1);
  const isBetweenWords = SPACE.test(letters[LONGEST - 1] ?? "");
  const lastSpace = room.findLastIndex((letter) => SPACE.test(letter));
  const words = isBetweenWords ? room : room.slice(0, lastSpace + 1);
  const kept = words.join("").length < LONGEST / 2 ? room : words;
  return `${kept.join("").trimEnd().replace(LOOSE_END, "")}${MARK}`;
}
