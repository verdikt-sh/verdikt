import type {
  AutomationTrigger,
  FlowEntry,
  Repo,
  TriggerTool,
} from "@repo/sdk";

import { useTriggerTools } from "~/api/tool.queries";
import {
  defaultFillsOf,
  type EventField,
  eventFieldsOf,
  type EventFills,
  fillsAskedBy,
} from "~/features/automations/lib/event-fills";
import {
  canStartIn,
  elsewhereOf,
  fillsKeyOf,
  givenValuesOf,
  peopleOf,
  type ToolElsewhere,
  type TriggerDraft,
  triggerToolKeyOf,
  type TriggerToolRef,
} from "~/features/automations/lib/trigger-draft";
import { LAUNCH_TEXT } from "~/features/automations/stores/automation-drafts";
import type { FormValues } from "~/lib/flow-form";

export type TriggerForm = {
  draft: TriggerDraft;
  tools: readonly TriggerTool[] | null;
  failed: boolean;
  reread: () => void;
  ref: TriggerToolRef | null;
  elsewhere: ToolElsewhere | null;
  tool: TriggerTool | null;
  values: FormValues;
  fields: readonly EventField[] | null;
  fills: EventFills;
  change: (changed: Partial<TriggerDraft>) => void;
  changeValue: (input: string, value: string) => void;
  filledBy: (input: string, field: string | null) => TriggerDraft;
  changeFill: (input: string, field: string | null) => void;
};

type Changes = {
  flow: FlowEntry | null;
  repo: Repo | null;
  repos: readonly Repo[];
  draft: TriggerDraft;
  onChange: (trigger: TriggerDraft) => void;
};

const NO_VALUES: FormValues = {};

const NO_FILLS: EventFills = {};

function refOf({ level, repoId, name }: TriggerToolRef): TriggerToolRef {
  return { level, repoId, name };
}

function onlyOneOf(tools: readonly TriggerTool[] | null): TriggerTool | null {
  const [only] = tools ?? [];
  return tools?.length === 1 && only?.problem === null ? only : null;
}

function fillsIn(
  { fills, savedFills }: TriggerDraft,
  {
    flow,
    ref,
    fields,
  }: {
    flow: FlowEntry | null;
    ref: TriggerToolRef | null;
    fields: readonly EventField[] | null;
  },
): EventFills {
  if (flow === null || ref === null) {
    return NO_FILLS;
  }
  const key = fillsKeyOf(ref, flow.id);
  const byDefault =
    fields === null || key === savedFills
      ? NO_FILLS
      : defaultFillsOf(flow, fields);
  return fillsAskedBy(flow, { ...byDefault, ...fills[key] });
}

export function useTriggerForm({
  flow,
  repo,
  repos,
  draft,
  onChange,
}: Changes): TriggerForm {
  const { tools: known, failed, reread } = useTriggerTools();
  const tools = known?.filter((one) => canStartIn(one, repo)) ?? null;
  const alone = onlyOneOf(tools);
  const ref = draft.tool ?? (alone === null ? null : refOf(alone));
  const key = ref === null ? null : triggerToolKeyOf(ref);
  const tool =
    tools?.find((one) => triggerToolKeyOf(refOf(one)) === key) ?? null;
  const values = key === null ? NO_VALUES : (draft.values[key] ?? NO_VALUES);
  const fields = tool === null ? null : eventFieldsOf(tool);
  const change = (changed: Partial<TriggerDraft>): void => {
    onChange({ ...draft, ...changed });
  };
  const filledBy = (input: string, field: string | null): TriggerDraft => {
    if (ref === null || flow === null) {
      return draft;
    }
    const at = fillsKeyOf(ref, flow.id);
    return {
      ...draft,
      fills: { ...draft.fills, [at]: { ...draft.fills[at], [input]: field } },
    };
  };
  return {
    draft,
    tools,
    failed,
    reread,
    ref,
    elsewhere: elsewhereOf(ref, { repo, repos }),
    tool,
    values,
    fields,
    fills: fillsIn(draft, { flow, ref, fields }),
    change,
    changeValue: (input, value) => {
      if (key !== null) {
        change({
          values: { ...draft.values, [key]: { ...values, [input]: value } },
        });
      }
    },
    filledBy,
    changeFill: (input, field) => {
      onChange(filledBy(input, field));
    },
  };
}

function whoseOf({ draft, tool }: TriggerForm): AutomationTrigger["whose"] {
  if (tool?.saysWhoActed === false) {
    return { kind: "everyone" };
  }
  return draft.whose === "chosen"
    ? { kind: "chosen", people: peopleOf(draft.people) }
    : { kind: draft.whose };
}

export function triggerOf(form: TriggerForm): AutomationTrigger | null {
  const { draft, ref, tool, values, fills } = form;
  if (ref === null) {
    return null;
  }
  const { [LAUNCH_TEXT]: launchText = null, ...inputs } = fills;
  return {
    kind: "tool",
    tool: { level: ref.level, name: ref.name },
    values: tool === null ? values : givenValuesOf(tool, values),
    whose: whoseOf(form),
    fills: {
      launchText,
      inputs: Object.fromEntries(
        Object.entries(inputs).flatMap(([input, field]) =>
          field === null ? [] : [[input, field]],
        ),
      ),
    },
    everyMinutes: draft.everyMinutes,
  };
}
