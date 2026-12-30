import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";

type StepAnswer = { reply: string; outputs: Record<string, string> };

function isStepAnswer(answer: unknown): answer is StepAnswer {
  return (
    typeof answer === "object" &&
    answer !== null &&
    "reply" in answer &&
    "outputs" in answer
  );
}

export function playStep(answerFile: string): string | null {
  const answer: unknown = JSON.parse(readFileSync(answerFile, "utf8"));
  if (!isStepAnswer(answer)) return null;
  for (const [name, value] of Object.entries(answer.outputs)) {
    spawnSync(
      "/bin/sh",
      ["-c", 'verdikt output "$1"', "sh", `${name}=${value}`],
      { stdio: "ignore" },
    );
  }
  return answer.reply;
}
