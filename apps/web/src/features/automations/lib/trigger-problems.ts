import type { TriggerTool } from "@repo/sdk";

import {
  askedInputsOf,
  peopleOf,
  type ToolElsewhere,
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
  elsewhere: ToolElsewhere | null;
  tool: TriggerTool | null;
  values: FormValues;
};

export const NO_TRIGGER_PROBLEMS: TriggerProblems = {
  tool: null,
  values: {},
  people: null,
};

function toolProblemOf({ tools, ref, elsewhere, tool }: Chosen): string | null {
  if (ref === null) {
    return messageOf("TRIGGER.TOOL_BLANK").text;
  }
  const named = { tool: ref.name };
  if (elsewhere !== null) {
    const { owner, repo } = elsewhere;
    return owner === null
      ? messageOf("TRIGGER.TOOL_OF_ANOTHER_REPO", { ...named, repo }).text
      : messageOf("TRIGGER.TOOL_ELSEWHERE", { ...named, owner, repo }).text;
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

export function triggerProblemsOf(chosen: Chosen): TriggerProblems {
  const { draft, tool } = chosen;
  const asksPeople = draft.whose === "chosen" && tool?.saysWhoActed !== false;
  return {
    tool: toolProblemOf(chosen),
    values: valueProblemsOf(chosen),
    people:
      asksPeople && peopleOf(draft.people).length === 0
        ? messageOf("TRIGGER.PEOPLE_BLANK").text
        : null,
  };
}
