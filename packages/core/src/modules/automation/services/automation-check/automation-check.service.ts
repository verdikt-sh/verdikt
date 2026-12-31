import { Injectable } from "@nestjs/common";
import {
  type AutomationAggregate,
  fillsOf,
} from "@repo/core/modules/automation/domain/automation/automation.aggregate";
import type {
  AutomationAgent,
  AutomationFlowLevel,
  AutomationPause,
} from "@repo/core/modules/automation/domain/automation/automation.types";
import {
  type HoldReason,
  NOTHING_HELD,
  type OccurrenceHold,
} from "@repo/core/modules/automation/domain/occurrence/occurrence.types";
import { EventFillDomainService } from "@repo/core/modules/automation/domain/services/event-fill/event-fill.domain-service";
import type { TriggerEventAggregate } from "@repo/core/modules/automation/domain/trigger-event/trigger-event.aggregate";
import {
  AutomationLookService,
  type Look,
  type Paused,
  pausedFor,
  UNFIT,
  type Unfit,
} from "@repo/core/modules/automation/services/automation-look/automation-look.service";
import {
  FlowSecretService,
  type KeptInputs,
} from "@repo/core/modules/flow-secret/flow-secret.service";
import {
  FlowNotFoundException,
  FlowScriptGoneException,
  FlowScriptUnreadableException,
} from "@repo/core/modules/flow/domain/flow/flow.exceptions";
import {
  type ExpandInput,
  FlowService,
  type StartCheck,
  type StartFlowTrust,
  type StartQuestion,
  type StartTools,
} from "@repo/core/modules/flow/flow.service";
import {
  RepoService,
  type RepoView,
} from "@repo/core/modules/repo/repo.service";
import { TaskService } from "@repo/core/modules/task/task.service";
import type { StartChoice } from "@repo/sdk/start-choice";

export type LaunchAsk = ExpandInput;

export interface AutomationLaunch {
  ask: LaunchAsk;
  choice: StartChoice;
  nowSecret: readonly string[];
}

export interface CheckedStart {
  repo: RepoView | null;
  event: TriggerEventAggregate | null;
}

export type AutomationCheck =
  | Paused
  | Unfit
  | {
      kind: "held";
      hold: OccurrenceHold;
      questions: readonly StartQuestion[];
      tools: StartTools["questions"];
      flowTrusts: readonly StartFlowTrust[];
      ask: LaunchAsk | null;
    }
  | { kind: "ready"; launch: AutomationLaunch };

interface Followed {
  repo: RepoView;
  agent: AutomationAgent | null;
}

interface CheckedAutomation {
  automation: AutomationAggregate;
  event: TriggerEventAggregate | null;
}

const NO_SECRET: KeptInputs = { state: "kept", values: {} };

function scriptsIn(metadata: Record<string, unknown> | null): string {
  const scripts = metadata?.scripts;
  return Array.isArray(scripts) ? scripts.join(", ") : "";
}

@Injectable()
export class AutomationCheckService {
  public constructor(
    private readonly flows: FlowService,
    private readonly flowSecrets: FlowSecretService,
    private readonly repos: RepoService,
    private readonly tasks: TaskService,
    private readonly fills: EventFillDomainService,
    private readonly looks: AutomationLookService,
  ) {}

  public async repoOf(id: string | null): Promise<RepoView | null> {
    return id === null
      ? null
      : ((await this.repos.connected()).find((repo) => repo.id === id) ?? null);
  }

  public async of(
    automation: AutomationAggregate,
    { repo, event }: CheckedStart,
  ): Promise<AutomationCheck> {
    if (repo === null) {
      return pausedFor("repo-missing");
    }
    const [look = pausedFor("flow-missing")] = await this.looksAt(repo, [
      { automation, event },
    ]);
    return this.follow(look, { repo, agent: automation.agent });
  }

  public async needsEvent(automation: AutomationAggregate): Promise<boolean> {
    if (automation.starts.kind !== "tool") {
      return false;
    }
    const repo = await this.repoOf(automation.repo.id);
    if (repo === null) {
      return false;
    }
    const [look] = await this.looksAt(repo, [{ automation, event: null }]);
    return look?.kind === "unfit";
  }

  public async pausesOf(
    repo: RepoView | null,
    checked: readonly CheckedAutomation[],
  ): Promise<(AutomationPause | null)[]> {
    if (repo === null) {
      return checked.map(() => pausedFor("repo-missing").pause);
    }
    const looks = await this.looksAt(repo, checked);
    return Promise.all(
      checked.map(async ({ automation }, index) => {
        const look = looks[index] ?? pausedFor("flow-missing");
        if (look.kind === "paused") {
          return look.pause;
        }
        if (look.kind === "unreadable" || automation.pause === null) {
          return automation.pause;
        }
        const check = await this.follow(look, {
          repo,
          agent: automation.agent,
        });
        return check.kind === "paused" ? check.pause : null;
      }),
    );
  }

  public async asksAt({
    repoId,
    level,
    name,
  }: {
    repoId: string;
    level: AutomationFlowLevel;
    name: string;
  }): Promise<number | null> {
    const repo = await this.repos.get(repoId);
    const [flow] = await this.flows.named({ repoId, startRef: repo.startRef }, [
      { level, name, inputs: {} },
    ]);
    return flow?.kind === "found" ? flow.asksAt : null;
  }

  private async follow(
    look: Look,
    { repo, agent }: Followed,
  ): Promise<AutomationCheck> {
    if (look.kind === "paused" || look.kind === "unfit") {
      return look;
    }
    if (look.kind === "unreadable") {
      return {
        kind: "held",
        hold: { ...NOTHING_HELD, reason: "secret", secrets: look.secrets },
        questions: [],
        tools: [],
        flowTrusts: [],
        ask: null,
      };
    }
    const choice = await this.tasks.startChoice(agent);
    const { model, effort, permissionMode, fastMode } = choice;
    const ask: LaunchAsk = {
      repoId: repo.id,
      prompt: look.prompt,
      choices: { model, effort, permissionMode, fastMode },
      stepsAgent: agent?.id ?? null,
      inputs: look.inputs,
      from: "base",
      startRef: repo.startRef,
      taskId: null,
      outside: look.outside,
      permissionCap:
        look.outside === null ? null : (agent?.permissionMode ?? "ask"),
    };
    const prepared = await this.prepared(ask);
    return "kind" in prepared
      ? prepared
      : this.judged(prepared, { ask, choice, nowSecret: look.nowSecret });
  }

  private async looksAt(
    repo: RepoView,
    checked: readonly CheckedAutomation[],
  ): Promise<Look[]> {
    const asked = await Promise.all(
      checked.map(async ({ automation, event }) => {
        const { id, flow, inputs, starts } = automation;
        const filled =
          event === null ? null : this.fills.filled(fillsOf(starts), event);
        const kept =
          inputs.secrets.length === 0
            ? NO_SECRET
            : await this.flowSecrets.keptInputs(id);
        return {
          kept,
          filled,
          level: flow.level,
          name: flow.name,
          inputs: {
            ...inputs.values,
            ...(kept.state === "kept" ? kept.values : {}),
            ...filled?.inputs,
          },
        };
      }),
    );
    const named = await this.flows.named(
      { repoId: repo.id, startRef: repo.startRef },
      asked,
    );
    return checked.map(({ automation }, index) =>
      this.looks.of(automation, {
        flow: named[index] ?? { kind: "missing" },
        kept: asked[index]?.kept ?? NO_SECRET,
        inputs: asked[index]?.inputs ?? {},
        filled: asked[index]?.filled ?? null,
      }),
    );
  }

  private async prepared(ask: LaunchAsk): Promise<StartCheck | Paused> {
    try {
      return await this.flows.prepare(ask);
    } catch (error) {
      if (error instanceof FlowNotFoundException) {
        return pausedFor("flow-missing");
      }
      if (error instanceof FlowScriptGoneException) {
        return pausedFor("flow-broken", {
          problem: `The flow runs a script that is not there: ${scriptsIn(error.metadata)}`,
        });
      }
      if (error instanceof FlowScriptUnreadableException) {
        return pausedFor("flow-broken", {
          problem: `A file the flow runs cannot be read: ${scriptsIn(error.metadata)}`,
        });
      }
      throw error;
    }
  }

  private judged(
    {
      refused,
      refusedOutside,
      questions,
      missing,
      missingAgents,
      secrets,
      signIns,
      tools,
      flowTrusts,
    }: StartCheck,
    launch: AutomationLaunch,
  ): AutomationCheck {
    if (refused !== null && refusedOutside) {
      return UNFIT;
    }
    if (refused !== null) {
      return pausedFor("flow-broken", { problem: refused });
    }
    const covered = new Set(flowTrusts.flatMap((trust) => trust.tools));
    const toolQuestions = (tools?.questions ?? []).filter(
      ({ name }) => !covered.has(name),
    );
    const hold = {
      ...NOTHING_HELD,
      scripts: [
        ...[...questions, ...toolQuestions].map(({ script, reason }) => ({
          script,
          reason,
        })),
        ...flowTrusts.map(({ path, diff }) => ({
          script: path,
          reason: diff === null ? ("new" as const) : ("changed" as const),
        })),
      ],
      commands: [...missingAgents.map(({ label }) => label), ...missing],
      secrets: [
        ...new Set(
          [...secrets, ...(tools?.secrets ?? [])]
            .filter(({ ready }) => !ready)
            .map(({ name }) => name),
        ),
      ],
      servers: signIns
        .filter(({ signedIn }) => !signedIn)
        .map(({ server }) => server),
    };
    const waits: [HoldReason, boolean][] = [
      ["scripts", hold.scripts.length > 0],
      ["command", hold.commands.length > 0],
      ["secret", hold.secrets.length > 0],
      ["sign-in", hold.servers.length > 0],
      ["model", !launch.choice.offered],
    ];
    const reason = waits.find(([, holds]) => holds)?.[0] ?? null;
    return reason === null
      ? { kind: "ready", launch }
      : {
          kind: "held",
          hold: { ...hold, reason },
          questions,
          tools: toolQuestions,
          flowTrusts,
          ask: launch.ask,
        };
  }
}
