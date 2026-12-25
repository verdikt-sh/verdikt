export const TASK_TITLE_LENGTH = 120;

export const PROMPT_MAX_LENGTH = 100_000;

export const SUGGEST_QUERY_MAX_LENGTH = 1024;

export const TASK_RUNS_AT_MOST = 1000;

const ELLIPSIS = "…";

export function taskTitleOf(prompt: string): string {
  const firstLine = prompt.split("\n").find((line) => line.trim() !== "");
  const letters = Array.from((firstLine ?? "").trim());
  if (letters.length <= TASK_TITLE_LENGTH) {
    return letters.join("");
  }
  const longest = TASK_TITLE_LENGTH - ELLIPSIS.length;
  const cut = letters.slice(0, longest).join("");
  const whole = /\s/u.test(letters[longest] ?? "")
    ? cut
    : cut.replace(/\S+$/u, "");
  const kept = (whole.length < TASK_TITLE_LENGTH / 2 ? cut : whole)
    .trimEnd()
    .replace(/[,;:.\-–—]+$/u, "");
  return `${kept}${ELLIPSIS}`;
}
