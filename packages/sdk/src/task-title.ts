export const TASK_TITLE_LENGTH = 120;

export const PROMPT_MAX_LENGTH = 100_000;

export const SUGGEST_QUERY_MAX_LENGTH = 1024;

export function taskTitleOf(prompt: string): string {
  const firstLine = prompt.split("\n").find((line) => line.trim() !== "");
  return Array.from((firstLine ?? "").trim())
    .slice(0, TASK_TITLE_LENGTH)
    .join("")
    .trimEnd();
}
