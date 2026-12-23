import { STEP_DONE_MARKER } from "@repo/core/modules/flow/domain/flow/flow.catalog";

export const RESOLVE_DONE_INSTRUCTION = `This session resolves a merge conflict for a step of a Verdikt flow. Verdikt checks the files for conflict markers each time your reply ends. Once no marker is left and both sides are kept, end your reply with a last line that holds exactly ${STEP_DONE_MARKER} and nothing else. Never write that line inside a code block.`;

export const REVIEW_DONE_INSTRUCTION = `This session reviews a merge for a step of a Verdikt flow. Once the review is done and what it found is fixed, end your reply with a last line that holds exactly ${STEP_DONE_MARKER} and nothing else. Never write that line inside a code block.`;

export function resolvePromptOf({
  lane,
  paths,
  hunks,
}: {
  lane: string;
  paths: readonly string[];
  hunks: number;
}): string {
  const files = paths.map((path) => `- ${path}`).join("\n");
  const counted = hunks === 1 ? "1 conflict" : `${String(hunks)} conflicts`;
  return [
    `Resolve the conflicts of ${lane}`,
    `Verdikt merged the lanes of this task one after the other, and the lane "${lane}" conflicts with the lanes merged before it: git wrote ${counted} into these files, between its markers (<<<<<<<, =======, >>>>>>>):`,
    files,
    `Resolve each conflict in place so the result keeps the intent of both sides: what the lanes merged before wanted, and what "${lane}" wanted. Remove every marker. Change nothing outside the conflicting hunks, and do not stage or commit anything.`,
  ].join("\n\n");
}

export function reviewPromptOf(start: string | null): string {
  const diff =
    start === null
      ? "the changes the merge made to this task"
      : `the diff from the commit the lanes started from to the task's files now (\`git diff ${start}\`)`;
  return `Review the merge\n\nVerdikt merged the lanes of this task into its files. Review ${diff}: look for what the merge broke or lost, such as a lane's change undone, code kept twice, or a conflict resolved against one side's intent, and fix it in place. Do not stage or commit anything.`;
}
