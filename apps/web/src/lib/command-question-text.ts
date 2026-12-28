import type { CommandQuestion } from "@repo/sdk";

import { MESSAGES } from "~/lib/messages";

function sentence(text: string): string {
  return /[.!?…]$/u.test(text) ? text : `${text}.`;
}

export function commandQuestionTitle({
  asker,
  action,
  subjects,
}: Pick<CommandQuestion, "asker" | "action" | "subjects">): string {
  return sentence(
    [`${asker} wants to ${action}`, subjects.join(", ")]
      .filter((part) => part !== "")
      .join(" "),
  );
}

export function commandQuestionNote(
  {
    details,
    cannotUndo,
    lasting,
  }: Pick<CommandQuestion, "details" | "cannotUndo" | "lasting">,
  { detailed }: { detailed: boolean },
): string | undefined {
  const said = [
    ...(detailed ? details.map(sentence) : []),
    ...(cannotUndo
      ? [lasting ?? MESSAGES["COMMAND_QUESTION.CANNOT_UNDO"].text]
      : []),
  ];
  return said.length === 0 ? undefined : said.join(" ");
}
