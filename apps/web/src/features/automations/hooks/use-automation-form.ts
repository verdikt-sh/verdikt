import type {
  AutomationErrors,
  FlowDetail,
  FlowEntry,
  FlowGroup,
  Repo,
  SchedulePreview,
} from "@repo/sdk";

import { useDefaultAgent } from "~/api/agent.queries";
import { useFlowAsks, useSchedulePreview } from "~/api/automation.queries";
import { useFlow, useFlowGroups } from "~/api/flow.queries";
import { useBranches, useRepos } from "~/api/repo.queries";
import { type OfferedSkills, useSkills } from "~/api/skill.queries";
import {
  type TriggerForm,
  triggerOf,
  useTriggerForm,
} from "~/features/automations/hooks/use-trigger-form";
import {
  type EventFills,
  isFilled,
} from "~/features/automations/lib/event-fills";
import {
  type FilledByEvent,
  type FormProblems,
  problemsOf,
} from "~/features/automations/lib/form-problems";
import { cappedAgentOf } from "~/features/automations/lib/trigger-draft";
import {
  NO_TRIGGER_PROBLEMS,
  triggerProblemsOf,
} from "~/features/automations/lib/trigger-problems";
import {
  type AutomationDraft,
  LAUNCH_TEXT,
  useDraftActions,
  useKeptDraft,
} from "~/features/automations/stores/automation-drafts";
import {
  type CalledSkills,
  useCalledSkills,
  useSkillSignOf,
} from "~/hooks/use-called-skills";
import { useShownSpace } from "~/hooks/use-current-organisation";
import { playedAgents, promptAgentOf } from "~/lib/agents";
import { capitalized } from "~/lib/capitalized";
import { repoOfFlow } from "~/lib/chosen-repo";
import {
  filledOf,
  type FormValues,
  initialValuesOf,
  offersSkills,
  takesPrompt,
} from "~/lib/flow-form";
import { recalled } from "~/lib/skill-tokens";
import { startAskOf } from "~/lib/start-ask";
import { defaultOf } from "~/lib/start-branches";

type EditedAutomation = {
  token: string;
  secrets: readonly string[];
  lost: readonly string[];
};

type FormSkills = {
  skills: OfferedSkills;
  called: CalledSkills;
  valuesFor: (agent: string) => AutomationDraft["values"];
};

type SecretsOfForm = { kept: readonly string[]; lost: readonly string[] };

export type AutomationForm = {
  draft: AutomationDraft;
  name: string;
  groups: readonly FlowGroup[] | null;
  groupsFailed: boolean;
  rereadGroups: () => void;
  flow: FlowEntry | null;
  repos: readonly Repo[];
  repo: Repo | null;
  branch: string | null;
  read: FlowDetail | null;
  values: FormValues;
  keptSecrets: readonly string[];
  skills: OfferedSkills;
  called: CalledSkills;
  preview: SchedulePreview | null;
  trigger: TriggerForm | null;
  asksAt: number | null;
  inOrganisation: boolean;
  problems: FormProblems;
  ownProblems: FormProblems;
  refused: AutomationErrors | null;
  change: (changed: Partial<AutomationDraft>) => void;
  changeValue: (input: string, value: string) => void;
  leaveEmpty: (input: string) => void;
};

const NO_GROUPS: readonly FlowGroup[] = [];

const NO_REPOS: readonly Repo[] = [];

const NO_VALUES: FormValues = {};

const NO_FILLS: EventFills = {};

const NO_SECRETS: SecretsOfForm = { kept: [], lost: [] };

function nameOfFlow(flow: FlowEntry | null): string {
  return flow === null ? "" : capitalized(flow.name.replace(/[-_]+/gu, " "));
}

function flowOf(
  groups: readonly FlowGroup[] | null,
  flowId: string | null,
): FlowEntry | null {
  const flows = (groups ?? NO_GROUPS).flatMap((group) => group.flows);
  return flows.find(({ id }) => id === flowId) ?? null;
}

function repoFor(
  flow: FlowEntry | null,
  { repos, repoId }: { repos: readonly Repo[]; repoId: string | null },
): Repo | null {
  if (flow?.level === "project") {
    return repoOfFlow(repos, flow.id);
  }
  const [only] = repos;
  const alone = repos.length === 1 ? (only ?? null) : null;
  return repos.find(({ id }) => id === repoId) ?? alone;
}

function useStartBranch(repo: Repo | null): string | null {
  const branches = useBranches(repo?.id ?? null).data?.branches ?? [];
  return repo === null
    ? null
    : (repo.startBranch?.name ?? defaultOf(branches)?.name ?? null);
}

function valuesOf(
  flow: FlowEntry | null,
  { draft, read }: { draft: AutomationDraft; read: FlowDetail | null },
): FormValues {
  const source = read?.source ?? null;
  return flow === null
    ? NO_VALUES
    : {
        ...initialValuesOf({ inputs: flow.inputs, source }),
        ...draft.values[flow.id],
      };
}

function secretsOf({
  flow,
  repo,
  start,
  edited,
}: {
  flow: FlowEntry | null;
  repo: Repo | null;
  start: AutomationDraft;
  edited: EditedAutomation | null;
}): SecretsOfForm {
  return edited !== null &&
    flow !== null &&
    flow.id === start.flowId &&
    repo?.id === start.repoId
    ? { kept: edited.secrets, lost: edited.lost }
    : NO_SECRETS;
}

function useAsksAt(flow: FlowEntry | null, repo: Repo | null): number | null {
  return useFlowAsks(
    flow === null || repo === null
      ? null
      : { repoId: repo.id, level: flow.level, name: flow.name },
  );
}

function recalledIn(
  values: FormValues,
  { flow, ...calls }: { flow: FlowEntry } & Parameters<typeof recalled>[1],
): FormValues {
  const prompts = new Set([
    LAUNCH_TEXT,
    ...flow.inputs.filter(takesPrompt).map(({ name }) => name),
  ]);
  return Object.fromEntries(
    Object.entries(values).map(([name, value]) => [
      name,
      prompts.has(name) ? recalled(value, calls) : value,
    ]),
  );
}

function useFormSkills(
  flow: FlowEntry | null,
  {
    repo,
    draft,
    read,
  }: { repo: Repo | null; draft: AutomationDraft; read: FlowDetail | null },
): FormSkills {
  const signOf = useSkillSignOf();
  const byDefault = useDefaultAgent();
  const repoId = offersSkills(flow) ? (repo?.id ?? null) : null;
  const start = startAskOf(repo);
  const agent =
    draft.agent?.id ??
    promptAgentOf(playedAgents(read?.agents ?? [], byDefault), byDefault);
  const called = useCalledSkills(repoId, { start, agent });
  return {
    skills: useSkills(repoId, start),
    called,
    valuesFor: (next) => {
      const typed = flow === null ? undefined : draft.values[flow.id];
      return flow === null || typed === undefined || next === agent
        ? draft.values
        : {
            ...draft.values,
            [flow.id]: recalledIn(typed, {
              flow,
              skills: called.skills,
              from: called.calling.sign,
              to: signOf(next),
            }),
          };
    },
  };
}

function eventOf({ ref, fields, fills }: TriggerForm): FilledByEvent | null {
  return ref === null ? null : { tool: ref.name, fields, fills };
}

export function useAutomationForm(
  form: string,
  {
    start,
    edited,
  }: { start: AutomationDraft; edited: EditedAutomation | null },
): AutomationForm {
  const { draft, errors: refused } = useKeptDraft(form) ?? {
    draft: start,
    errors: null,
  };
  const { keep } = useDraftActions();
  const { groups, failed, reread } = useFlowGroups();
  const repos = useRepos().data?.repos ?? NO_REPOS;
  const flow = flowOf(groups, draft.flowId);
  const repo = repoFor(flow, { repos, repoId: draft.repoId });
  const branch = useStartBranch(repo);
  const read = useFlow(flow?.id ?? null).flow;
  const { skills, called, valuesFor } = useFormSkills(flow, {
    repo,
    draft,
    read,
  });
  const values = valuesOf(flow, { draft, read });
  const isScheduled = draft.startsBy === "schedule";
  const preview = useSchedulePreview(isScheduled ? draft.cron : null);
  const asksAt = useAsksAt(flow, repo);
  const inOrganisation = useShownSpace().current !== null;
  const secrets = secretsOf({ flow, repo, start, edited });
  const name = draft.name ?? nameOfFlow(flow);

  const change = (changed: Partial<AutomationDraft>): void => {
    const { agent } = changed;
    const typed = agent ? { values: valuesFor(agent.id) } : {};
    keep(form, { draft: { ...draft, ...typed, ...changed }, errors: null });
  };
  const valuesWith = (
    input: string,
    value: string,
  ): AutomationDraft["values"] =>
    flow === null
      ? draft.values
      : {
          ...draft.values,
          [flow.id]: { ...draft.values[flow.id], [input]: value },
        };
  const trigger = useTriggerForm({
    flow,
    draft: draft.trigger,
    onChange: (changed) => {
      change({ trigger: changed });
    },
  });
  const problemsWith = (errors: AutomationErrors | null): FormProblems =>
    problemsOf({
      ...filled,
      refused: errors,
      trigger: isScheduled
        ? NO_TRIGGER_PROBLEMS
        : triggerProblemsOf(trigger, errors?.tool ?? null),
    });

  const filled = {
    name,
    token: flow?.token ?? edited?.token ?? "",
    flow,
    repo,
    missing: edited !== null && draft.flowId === start.flowId,
    event: isScheduled ? null : eventOf(trigger),
    inputs: { values, skills, ...secrets },
  };

  return {
    draft,
    name,
    groups,
    groupsFailed: groups === null && failed,
    rereadGroups: reread,
    flow,
    repos,
    repo,
    branch,
    read,
    values,
    keptSecrets: secrets.kept,
    skills,
    called,
    preview: isScheduled ? preview : null,
    trigger: isScheduled ? null : trigger,
    asksAt,
    inOrganisation,
    problems: problemsWith(refused),
    ownProblems: problemsWith(null),
    refused,
    change,
    changeValue: (input, value) => {
      change({ values: valuesWith(input, value) });
    },
    leaveEmpty: (input) => {
      change({
        values: valuesWith(input, ""),
        trigger: trigger.filledBy(input, null),
      });
    },
  };
}

function agentOf({
  draft,
  trigger,
}: Pick<AutomationForm, "draft" | "trigger">): AutomationDraft["agent"] {
  return trigger === null
    ? draft.agent
    : cappedAgentOf(draft.agent, trigger.draft);
}

export function fieldsOf(form: AutomationForm) {
  const { flow, repo, name, values, draft, trigger } = form;
  const starts =
    trigger === null
      ? { kind: "schedule" as const, cron: draft.cron.trim() }
      : triggerOf(trigger);
  if (flow === null || repo === null || starts === null) {
    return null;
  }
  const fills = trigger?.fills ?? NO_FILLS;
  const agent = agentOf(form);
  return {
    name: name.trim(),
    flow: { level: flow.level, name: flow.name },
    repoId: repo.id,
    launchText:
      flow.launchAsk === "text" && !isFilled(fills, LAUNCH_TEXT)
        ? (values[LAUNCH_TEXT] ?? "").trim()
        : null,
    inputs: filledOf(
      flow.inputs.filter((input) => !isFilled(fills, input.name)),
      values,
    ),
    ...(agent === null ? {} : { agent }),
    starts,
  };
}
