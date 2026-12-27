export const TASK_TITLE_LENGTH = 120;

export const PROMPT_MAX_LENGTH = 100_000;

export const SUGGEST_QUERY_MAX_LENGTH = 1024;

export const TASK_RUNS_AT_MOST = 1000;

export const COMMENTED_TASKS_AT_MOST = 1000;

const ELLIPSIS = "…";

export function taskTitleOf(prompt: string, reserved = 0): string {
  const firstLine = prompt.split("\n").find((line) => line.trim() !== "");
  const letters = Array.from((firstLine ?? "").trim());
  const longest = TASK_TITLE_LENGTH - reserved;
  if (letters.length <= longest) {
    return letters.join("");
  }
  const room = longest - ELLIPSIS.length;
  const cut = letters.slice(0, room).join("");
  const whole = /\s/u.test(letters[room] ?? "")
    ? cut
    : cut.replace(/\S+$/u, "");
  const kept = (whole.length < longest / 2 ? cut : whole)
    .trimEnd()
    .replace(/[,;:.\-–—]+$/u, "");
  return `${kept}${ELLIPSIS}`;
}
