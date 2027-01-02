import type {
  AutomationAgent,
  AutomationTrigger,
  PermissionMode,
  Repo,
  ToolInput,
  ToolLevel,
  TriggerTool,
} from "@repo/sdk";

import type { EventFills } from "~/features/automations/lib/event-fills";
import type { FormValues } from "~/lib/flow-form";
import { toolKeyOf } from "~/lib/tool-ref";
import { givenOf } from "~/lib/tool-values";

export type TriggerToolRef = {
  level: ToolLevel;
  repoId: string | null;
  name: string;
};

export type ToolElsewhere = { owner: string | null; repo: string };

export type Whose = AutomationTrigger["whose"]["kind"];

export type TriggerDraft = {
  tool: TriggerToolRef | null;
  values: Readonly<Record<string, FormValues>>;
  whose: Whose;
  people: string;
  fills: Readonly<Record<string, EventFills>>;
  savedFills: string | null;
  everyMinutes: number;
  mode: PermissionMode | null;
};

export const FIRST_MODE = "ask" satisfies PermissionMode;

export const NEW_TRIGGER: TriggerDraft = {
  tool: null,
  values: {},
  whose: "mine",
  people: "",
  fills: {},
  savedFills: null,
  everyMinutes: 1,
  mode: null,
};

const LINE = /\r?\n/u;

export function triggerToolKeyOf({ level, ...ref }: TriggerToolRef): string {
  return `${level}:${toolKeyOf(ref)}`;
}

export function canStartIn(
  { level, repoId }: Pick<TriggerToolRef, "level" | "repoId">,
  repo: Pick<Repo, "id"> | null,
): boolean {
  return level === "personal" || repo === null || repoId === repo.id;
}

export function elsewhereOf(
  ref: TriggerToolRef | null,
  { repo, repos }: { repo: Repo | null; repos: readonly Repo[] },
): ToolElsewhere | null {
  if (ref === null || repo === null || canStartIn(ref, repo)) {
    return null;
  }
  const owner = repos.find(({ id }) => id === ref.repoId)?.name ?? null;
  return { owner, repo: repo.name };
}

export function fillsKeyOf(tool: TriggerToolRef, flowId: string): string {
  return `${triggerToolKeyOf(tool)}>${flowId}`;
}

export function triggerDraftOf(
  { tool, values, whose, fills, everyMinutes }: AutomationTrigger,
  {
    flowId,
    repoId,
    agent,
    launchText,
  }: {
    flowId: string | null;
    repoId: string | null;
    agent: AutomationAgent | null;
    launchText: string;
  },
): TriggerDraft {
  const ref = { ...tool, repoId: tool.level === "personal" ? null : repoId };
  const key = flowId === null ? null : fillsKeyOf(ref, flowId);
  return {
    tool: ref,
    values: { [triggerToolKeyOf(ref)]: values },
    whose: whose.kind,
    people: whose.kind === "chosen" ? whose.people.join("\n") : "",
    fills:
      key === null
        ? {}
        : { [key]: { ...fills.inputs, [launchText]: fills.launchText } },
    savedFills: key,
    everyMinutes,
    mode: agent?.permissionMode ?? null,
  };
}

export function peopleOf(people: string): string[] {
  const ids = people.split(LINE).map((one) => one.trim());
  return [...new Set(ids.filter((one) => one !== ""))];
}

export function askedInputsOf({
  inputs,
}: Pick<TriggerTool, "inputs">): ToolInput[] {
  return inputs.map((input) => ({ ...input, many: false }));
}

export function givenValuesOf(
  tool: Pick<TriggerTool, "inputs">,
  typed: FormValues,
): FormValues {
  const { values } = givenOf(askedInputsOf(tool), typed);
  return Object.fromEntries(
    Object.entries(values).flatMap(([name, [value]]) =>
      value === undefined || !Object.hasOwn(typed, name) ? [] : [[name, value]],
    ),
  );
}

export function cappedAgentOf(
  agent: AutomationAgent | null,
  { mode }: Pick<TriggerDraft, "mode">,
): AutomationAgent | null {
  return agent === null
    ? null
    : { ...agent, permissionMode: mode ?? FIRST_MODE };
}
