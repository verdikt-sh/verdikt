import type { CommandsOf } from "./command-card.js";
import type { variantContract } from "./variant.contract.js";

export const variantCommands = {
  step: {
    command: "variant changes <step>",
    help: "List the files each variant of a step changed",
    also: ["compare variants"],
    options: {
      variant: { value: "variant", help: "Only this variant" },
    },
    takes: ["task"],
    effect: "read",
    example: "verdikt variant changes build --task 7f3a",
  },
  fileDiff: {
    command: "variant diff <variant> <file>",
    help: "Print what a variant changed in a file",
    takes: ["task"],
    effect: "read",
    example: "verdikt variant diff build/b src/login.ts --task 7f3a",
  },
  leftConflict: {
    command: "run conflict",
    help: "List the files still in conflict in a task",
    also: ["merge conflict"],
    takes: ["task"],
    effect: "read",
    example: "verdikt run conflict --task 7f3a",
  },
  putBackMerge: {
    command: "run put-back-merge",
    help: "Take back a merge that ended in conflict",
    also: ["abort a merge"],
    takes: ["task"],
    effect: "ask",
    asks: "answers-for-person",
    question: "take back the merge of the task",
    done: "Took back the merge of",
    example: "verdikt run put-back-merge --task 7f3a",
  },
  chooseVersion: {
    command: "run choose-version <step> <lane> <file> <version>",
    help: "Choose the version kept of a file in conflict: before, lane or as-is",
    takes: ["task", "run"],
    effect: "ask",
    asks: "answers-for-person",
    question: "choose the version of a file that a merge keeps, in the step",
    done: "Chose a version in",
    example: "verdikt run choose-version join b logo.png lane --run 7f3a",
  },
} as const satisfies CommandsOf<typeof variantContract>;
