import type { CommandsOf } from "./command-card.js";
import type { commandQuestionContract } from "./command-question.contract.js";

export const commandQuestionCommands = {
  watchOpen: {
    command: "question list",
    help: "List what agents and scripts asked and nobody answered yet",
    also: ["pending", "waiting for me", "approvals"],
    takes: ["watch"],
    effect: "read",
    example: "verdikt question list",
  },
  answer: {
    command: "question answer <question> <answer>",
    help: "Answer yes or no to what an agent asked, for a person only",
    also: ["allow", "deny"],
    takes: ["yes"],
    effect: "ask",
    asks: "answers-for-person",
    question: "answer in your place the question",
    done: "Answered",
    example: "verdikt question answer 7f3a yes",
  },
} as const satisfies CommandsOf<typeof commandQuestionContract>;
