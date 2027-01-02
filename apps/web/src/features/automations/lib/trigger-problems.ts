import type { AutomationErrors, TriggerTool } from "@repo/sdk";

import {
  askedInputsOf,
  peopleOf,
  type TriggerDraft,
  type TriggerToolRef,
} from "~/features/automations/lib/trigger-draft";
import type { FormValues } from "~/lib/flow-form";
import { messageOf } from "~/lib/messages";
import { valueProblem } from "~/lib/tool-values";

export type TriggerProblems = {
  tool: string | null;
  values: FormValues;
  people: string | null;
};

type Chosen = {
  draft: Pick<TriggerDraft, "whose" | "people">;
  tools: readonly TriggerTool[] | null;
  ref: TriggerToolRef | null;
  tool: TriggerTool | null;
  values: FormValues;
};

export const NO_TRIGGER_PROBLEMS: TriggerProblems = {
  tool: null,
  values: {},
  people: null,
};

function toolProblemOf(
  { tools, ref, tool }: Chosen,
  refused: AutomationErrors["tool"],
): string | null {
  if (ref === null) {
    return messageOf("TRIGGER.TOOL_BLANK").text;
  }
  const named = { tool: ref.name };
  if (refused === "not-personal") {
    return messageOf("TRIGGER.TOOL_NOT_PERSONAL", named).text;
  }
  if (tool === null) {
    return tools === null
      ? null
      : messageOf("TRIGGER.TOOL_MISSING", named).text;
  }
  return tool.problem === null
    ? null
    : messageOf("TRIGGER.TOOL_BROKEN", { ...named, problem: tool.problem })
        .text;
}

function valueProblemsOf({ tool, values }: Chosen): FormValues {
  return tool === null
    ? {}
    : Object.fromEntries(
        askedInputsOf(tool).flatMap((input) => {
          const problem = valueProblem(input, values);
          return problem === null ? [] : [[input.name, problem]];
        }),
      );
}

export function triggerProblemsOf(
  chosen: Chosen,
  refused: AutomationErrors["tool"],
): TriggerProblems {
  const { draft, tool } = chosen;
  const asksPeople = draft.whose === "chosen" && tool?.saysWhoActed !== false;
  return {
    tool: toolProblemOf(chosen, refused),
    values: valueProblemsOf(chosen),
    people:
      asksPeople && peopleOf(draft.people).length === 0
        ? messageOf("TRIGGER.PEOPLE_BLANK").text
        : null,
  };
}
