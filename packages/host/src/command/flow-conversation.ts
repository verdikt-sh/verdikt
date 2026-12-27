import {
  type CallAnswer,
  type CommandOutput,
  isAnswerOf,
} from "@repo/host/command/command-plan";
import { quoted } from "@repo/host/command/command-text";
import type { CommandLine } from "@repo/host/command/command-words";
import { shortIdOf } from "@repo/host/command/object-names";

export function flowConversationStarted(
  answers: readonly CallAnswer[],
  { words }: CommandLine,
): CommandOutput | null {
  const [task] = answers.flatMap((answer) =>
    isAnswerOf("task.changeFlow", answer) ||
    isAnswerOf("task.newFlow", answer) ||
    isAnswerOf("task.writeTool", answer)
      ? [answer.output]
      : [],
  );
  if (task === undefined) {
    return null;
  }
  const flow = words.flow ?? words.tool ?? words.name;
  const id = shortIdOf(task.id);
  return {
    data: task,
    text: `Started a conversation about ${quoted(typeof flow === "string" ? flow : task.title)}. Follow it: verdikt task show ${id}. Undo: verdikt task archive ${id}`,
  };
}
