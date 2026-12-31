import { Injectable } from "@nestjs/common";
import {
  type AutomationAggregate,
  fillsOf,
} from "@repo/core/modules/automation/domain/automation/automation.aggregate";
import type {
  AutomationAgent,
  AutomationFlow,
  AutomationFlowLevel,
  AutomationInputFault,
  AutomationPause,
  EventFills,
  PauseReason,
} from "@repo/core/modules/automation/domain/automation/automation.types";
import {
  type HoldReason,
  NOTHING_HELD,
  type OccurrenceHold,
} from "@repo/core/modules/automation/domain/occurrence/occurrence.types";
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
  type NamedFlow,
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

interface Paused {
  kind: "paused";
  pause: AutomationPause;
}

export type AutomationCheck =
  | Paused
  | {
      kind: "held";
      hold: OccurrenceHold;
      questions: readonly StartQuestion[];
      tools: StartTools["questions"];
      flowTrusts: readonly StartFlowTrust[];
      ask: LaunchAsk | null;
    }
  | { kind: "ready"; launch: AutomationLaunch };

type Look =
  | Paused
  | { kind: "unreadable"; secrets: readonly string[] }
  | {
      kind: "fine";
      prompt: string;
      inputs: Record<string, string> | null;
      nowSecret: string[];
    };

interface Followed {
  repo: RepoView;
  agent: AutomationAgent | null;
}

interface LookInput {
  flow: NamedFlow;
  kept: KeptInputs;
  inputs: Record<string, string>;
  fills: EventFills;
}

interface LookedAt {
  automations: readonly AutomationAggregate[];
  awaitsEvents: boolean;
}

const NO_FILLS: EventFills = { inputs: {}, launchText: null };

const NO_SECRET: KeptInputs = { state: "kept", values: {} };

function pausedFor(
  reason: PauseReason,
  details: Partial<Omit<AutomationPause, "reason">> = {},
): Paused {
  return {
    kind: "paused",
    pause: { reason, inputs: [], problem: null, ...details },
  };
}

function scriptsIn(metadata: Record<string, unknown> | null): string {
  const scripts = metadata?.scripts;
  return Array.isArray(scripts) ? scripts.join(", ") : "";
}

function waitsForAnEvent({ starts }: AutomationAggregate): boolean {
  const { inputs, launchText } = fillsOf(starts);
  return launchText !== null || Object.keys(inputs).length > 0;
}

export function launchPromptOf(
  { name }: Pick<AutomationFlow, "name">,
  text: string | null,
): string {
  return text === null ? `/${name}` : `/${name} ${text}`;
}

@Injectable()
export class AutomationCheckService {
  public constructor(
    private readonly flows: FlowService,
    private readonly flowSecrets: FlowSecretService,
    private readonly repos: RepoService,
    private readonly tasks: TaskService,
  ) {}

  public async repoOf(id: string | null): Promise<RepoView | null> {
    return id === null
      ? null
      : ((await this.repos.connected()).find((repo) => repo.id === id) ?? null);
  }

  public async of(
    automation: AutomationAggregate,
    repo: RepoView | null,
  ): Promise<AutomationCheck> {
    if (repo === null) {
      return pausedFor("repo-missing");
    }
    const [look = pausedFor("flow-missing")] = await this.looksAt(repo, {
      automations: [automation],
      awaitsEvents: false,
    });
    return this.follow(look, { repo, agent: automation.agent });
  }

  public async pausesOf(
    repo: RepoView | null,
    automations: readonly AutomationAggregate[],
  ): Promise<(AutomationPause | null)[]> {
    if (repo === null) {
      return automations.map(() => pausedFor("repo-missing").pause);
    }
    const looks = await this.looksAt(repo, {
      automations,
      awaitsEvents: true,
    });
    return Promise.all(
      automations.map(async (automation, index) => {
        const look = looks[index] ?? pausedFor("flow-missing");
        if (look.kind === "paused") {
          return look.pause;
        }
        if (look.kind === "unreadable" || automation.pause === null) {
          return automation.pause;
        }
        if (waitsForAnEvent(automation)) {
          return null;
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
    if (look.kind === "paused") {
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
    };
    const prepared = await this.prepared(ask);
    return "kind" in prepared
      ? prepared
      : this.judged(prepared, { ask, choice, nowSecret: look.nowSecret });
  }

  private async looksAt(
    repo: RepoView,
    { automations, awaitsEvents }: LookedAt,
  ): Promise<Look[]> {
    const asked = await Promise.all(
      automations.map(async ({ id, flow, inputs }) => {
        const kept =
          inputs.secrets.length === 0
            ? NO_SECRET
            : await this.flowSecrets.keptInputs(id);
        return {
          kept,
          level: flow.level,
          name: flow.name,
          inputs: {
            ...inputs.values,
            ...(kept.state === "kept" ? kept.values : {}),
          },
        };
      }),
    );
    const named = await this.flows.named(
      { repoId: repo.id, startRef: repo.startRef },
      asked,
    );
    return automations.map((automation, index) =>
      this.lookOf(automation, {
        flow: named[index] ?? { kind: "missing" },
        kept: asked[index]?.kept ?? NO_SECRET,
        inputs: asked[index]?.inputs ?? {},
        fills: awaitsEvents ? fillsOf(automation.starts) : NO_FILLS,
      }),
    );
  }

  private lookOf(
    {
      flow: named,
      launchText,
      inputs: { values, secrets },
    }: AutomationAggregate,
    { flow, kept, inputs, fills }: LookInput,
  ): Look {
    if (flow.kind === "missing") {
      return pausedFor("flow-missing");
    }
    if (flow.kind === "broken") {
      return pausedFor("flow-broken", { problem: flow.problem });
    }
    if (flow.onCheckout) {
      return pausedFor("flow-on-checkout");
    }
    const unread = kept.state === "unreadable";
    const lost = flow.inputs
      .filter(({ name }) => secrets.includes(name) && !(name in inputs))
      .map(({ name, label }): AutomationInputFault => ({
        name,
        label,
        kind: "missing",
      }));
    const others = flow.faults.filter(
      ({ name, kind }) =>
        !lost.some((fault) => fault.name === name) &&
        !(kind === "missing" && Object.hasOwn(fills.inputs, name)),
    );
    const faults = unread ? others : [...lost, ...others];
    if (faults.length > 0) {
      return pausedFor("input-missing", { inputs: faults });
    }
    const takesText = flow.launchAsk === "text";
    if (takesText && launchText === null && fills.launchText === null) {
      return pausedFor("launch-text-missing");
    }
    return unread
      ? { kind: "unreadable", secrets }
      : {
          kind: "fine",
          prompt: launchPromptOf(named, takesText ? launchText : null),
          inputs: takesText ? null : inputs,
          nowSecret: flow.inputs
            .filter(({ name, secret }) => secret && name in values)
            .map(({ name }) => name),
        };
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
