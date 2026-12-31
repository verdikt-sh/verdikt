import { Inject, Injectable } from "@nestjs/common";
import { uuidV7 } from "@repo/core/libs/ids/uuid-v7";
import {
  AUTOMATION_REPOSITORY,
  type AutomationRepositoryPort,
} from "@repo/core/modules/automation/database/automation/automation.repository.port";
import {
  AutomationAggregate,
  fillsOf,
} from "@repo/core/modules/automation/domain/automation/automation.aggregate";
import { AutomationRepoNotConnectedException } from "@repo/core/modules/automation/domain/automation/automation.exceptions";
import {
  type AutomationAgent,
  type AutomationDraft,
  type AutomationErrors,
  type AutomationFlow,
  type AutomationInputFault,
  type AutomationStart,
} from "@repo/core/modules/automation/domain/automation/automation.types";
import { EventFillDomainService } from "@repo/core/modules/automation/domain/services/event-fill/event-fill.domain-service";
import { AutomationCheckService } from "@repo/core/modules/automation/services/automation-check/automation-check.service";
import { launchPromptOf } from "@repo/core/modules/automation/services/automation-look/automation-look.service";
import { AutomationNoticeService } from "@repo/core/modules/automation/services/automation-notice/automation-notice.service";
import { AutomationRecheckService } from "@repo/core/modules/automation/services/automation-recheck/automation-recheck.service";
import { AutomationTurnService } from "@repo/core/modules/automation/services/automation-turn/automation-turn.service";
import { ScheduleService } from "@repo/core/modules/automation/services/schedule/schedule.service";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import { FlowSecretService } from "@repo/core/modules/flow-secret/flow-secret.service";
import {
  FlowService,
  type NamedFlow,
} from "@repo/core/modules/flow/flow.service";
import { PreferenceService } from "@repo/core/modules/preference/preference.service";
import {
  RepoService,
  type RepoView,
} from "@repo/core/modules/repo/repo.service";
import { AUTOMATION_NAME_LENGTH } from "@repo/sdk/automation-title";
import { PROMPT_MAX_LENGTH } from "@repo/sdk/task-title";

type Values = Readonly<Record<string, string>>;

export interface AutomationInput {
  name: string;
  flow: AutomationFlow;
  repoId: string;
  launchText: string | null;
  inputs: Values;
  agent: AutomationAgent | null;
  starts: AutomationStart;
}

export interface CreateAutomationInput extends AutomationInput {
  orgId: string | null;
}

export interface UpdateAutomationInput extends AutomationInput {
  id: string;
}

export type AutomationSaved =
  | { saved: string; errors: null }
  | { saved: null; errors: AutomationErrors };

interface Checked {
  errors: AutomationErrors;
  draft: AutomationDraft | null;
  secrets: Values;
}

interface CheckedFlow {
  flow: NamedFlow;
  repo: RepoView;
  filled: Values;
  agent: AutomationAgent | null;
}

interface KeptOfBefore {
  secrets: Values;
  agent: AutomationAgent | null;
}

const NO_VALUES: Values = {};

const NOTHING_BEFORE: KeptOfBefore = { secrets: NO_VALUES, agent: null };

function filledIn(inputs: Values): Values {
  return Object.fromEntries(
    Object.entries(inputs).filter(([, value]) => value.trim() !== ""),
  );
}

function notKept(errors: AutomationErrors): AutomationErrors {
  return { ...errors, secrets: "not-kept" };
}

function withoutExcused(
  flow: NamedFlow,
  { kept, given, fills }: { kept: Values; given: Values; fills: Values },
): NamedFlow {
  return flow.kind === "found"
    ? {
        ...flow,
        faults: flow.faults.filter(
          ({ name, kind }) =>
            !(kind === "missing" && Object.hasOwn(fills, name)) &&
            (kind !== "unknown" || !(name in kept) || name in given),
        ),
      }
    : flow;
}

function withSecretsOfElsewhere(
  draft: AutomationDraft,
  { flow, inputs }: AutomationAggregate,
): AutomationDraft {
  if (flow.level !== draft.flow.level || flow.name !== draft.flow.name) {
    return draft;
  }
  const { values, secrets } = draft.inputs;
  const elsewhere = inputs.secrets.filter(
    (name) => !secrets.includes(name) && !Object.hasOwn(values, name),
  );
  return {
    ...draft,
    inputs: { values, secrets: [...secrets, ...elsewhere] },
  };
}

function takesLaunchText(flow: NamedFlow | null): boolean {
  return flow?.kind === "found" && flow.launchAsk === "text";
}

function isRefused(errors: AutomationErrors): boolean {
  return (
    errors.name !== null ||
    errors.repo !== null ||
    errors.flow !== null ||
    errors.launchText !== null ||
    errors.inputs.length > 0 ||
    errors.secrets !== null ||
    errors.tool !== null ||
    errors.cron !== null
  );
}

@Injectable()
export class AutomationChangeService {
  public constructor(
    @Inject(AUTOMATION_REPOSITORY)
    private readonly automations: AutomationRepositoryPort,
    private readonly turns: AutomationTurnService,
    private readonly notice: AutomationNoticeService,
    private readonly checks: AutomationCheckService,
    private readonly eventFills: EventFillDomainService,
    private readonly rechecks: AutomationRecheckService,
    private readonly schedule: ScheduleService,
    private readonly flows: FlowService,
    private readonly flowSecrets: FlowSecretService,
    private readonly repos: RepoService,
    private readonly preferences: PreferenceService,
    private readonly clock: ClockService,
  ) {}

  public async create({
    orgId,
    ...input
  }: CreateAutomationInput): Promise<AutomationSaved> {
    const { errors, draft, secrets } = await this.checked(
      input,
      NOTHING_BEFORE,
    );
    if (draft === null) {
      return { saved: null, errors };
    }
    const at = this.clock.now();
    const id = uuidV7(at);
    if (!(await this.keptSecrets(id, secrets))) {
      return { saved: null, errors: notKept(errors) };
    }
    const owner = await this.preferences.writeIdentity(at, orgId);
    try {
      await this.automations.save(
        AutomationAggregate.create({ id, owner, draft, at }),
      );
    } catch (error) {
      await this.flowSecrets.forgetKeptInputs(id);
      throw error;
    }
    this.notice.changed(id);
    return { saved: id, errors: null };
  }

  public async update({
    id,
    ...input
  }: UpdateAutomationInput): Promise<AutomationSaved> {
    const outcome: {
      errors: AutomationErrors | null;
      replaced: Values | null;
    } = { errors: null, replaced: null };
    try {
      await this.turns.change(id, async (automation) => {
        const before = await this.keptOf(automation);
        const known = this.answersSameFlow(automation, input)
          ? before
          : NO_VALUES;
        const { errors, draft, secrets } = await this.checked(input, {
          secrets: known ?? NO_VALUES,
          agent: automation.agent,
        });
        if (known === null) {
          outcome.errors = notKept(errors);
          return false;
        }
        if (draft === null) {
          outcome.errors = errors;
          return false;
        }
        if (!(await this.keptSecrets(id, secrets))) {
          outcome.errors = notKept(errors);
          return false;
        }
        outcome.replaced = before;
        automation.change(
          automation.runsHere
            ? draft
            : withSecretsOfElsewhere(draft, automation),
          this.clock.now(),
        );
        return true;
      });
    } catch (error) {
      if (outcome.replaced !== null) {
        await this.keptSecrets(id, outcome.replaced);
      }
      throw error;
    }
    return outcome.errors === null
      ? { saved: id, errors: null }
      : { saved: null, errors: outcome.errors };
  }

  public async turn(id: string, enabled: boolean): Promise<void> {
    await this.turns.change(id, async (automation) => {
      const takesOver = enabled && !automation.runsHere;
      if (
        takesOver &&
        (await this.checks.repoOf(automation.repo.id)) === null
      ) {
        throw new AutomationRepoNotConnectedException(
          "the repo of this automation is not connected",
          { metadata: { id } },
        );
      }
      return automation.turn(enabled, this.clock.now());
    });
    if (enabled) {
      void this.rechecks.recheckOne(id);
    }
  }

  public async remove(id: string): Promise<void> {
    await this.turns.change(id, async (automation) => {
      const at = this.clock.now();
      await this.turns.setHeldAside(id, at);
      await this.flowSecrets.forgetKeptInputs(id);
      automation.remove(at);
      return true;
    });
  }

  private answersSameFlow(
    { flow, repo }: AutomationAggregate,
    input: AutomationInput,
  ): boolean {
    return (
      flow.level === input.flow.level &&
      flow.name === input.flow.name &&
      repo.id === input.repoId
    );
  }

  private async keptOf({
    id,
    inputs,
  }: AutomationAggregate): Promise<Values | null> {
    if (inputs.secrets.length === 0) {
      return NO_VALUES;
    }
    const kept = await this.flowSecrets.keptInputs(id);
    return kept.state === "kept" ? kept.values : null;
  }

  private async keptSecrets(id: string, secrets: Values): Promise<boolean> {
    if (Object.keys(secrets).length > 0) {
      return this.flowSecrets.keepInputs(id, secrets);
    }
    await this.flowSecrets.forgetKeptInputs(id);
    return true;
  }

  private async checked(
    input: AutomationInput,
    { secrets: kept, agent }: KeptOfBefore,
  ): Promise<Checked> {
    const filled = filledIn({ ...kept, ...input.inputs });
    const repo = await this.checks.repoOf(input.repoId);
    const [named = null] =
      repo === null
        ? []
        : await this.flows.named({ repoId: repo.id, startRef: repo.startRef }, [
            { ...input.flow, inputs: filled },
          ]);
    const flow =
      named === null
        ? null
        : withoutExcused(named, {
            kept,
            given: input.inputs,
            fills: fillsOf(input.starts).inputs,
          });
    const errors: AutomationErrors = {
      ...this.flowErrors(flow, fillsOf(input.starts).inputs),
      name: this.nameError(input.name),
      repo: repo === null ? "missing" : null,
      launchText: this.launchTextError(input, flow),
      secrets: null,
      tool:
        input.starts.kind === "tool" && input.starts.tool.level !== "personal"
          ? "not-personal"
          : null,
      cron:
        input.starts.kind === "schedule"
          ? this.schedule.problemOf(input.starts.cron)
          : null,
    };
    return repo === null || flow === null || isRefused(errors)
      ? { errors, draft: null, secrets: NO_VALUES }
      : {
          errors,
          ...(await this.draftOf(input, {
            flow,
            repo,
            filled,
            agent: input.agent ?? agent,
          })),
        };
  }

  private nameError(name: string): AutomationErrors["name"] {
    const { length } = Array.from(name.trim());
    if (length === 0) {
      return "blank";
    }
    return length > AUTOMATION_NAME_LENGTH ? "too-long" : null;
  }

  private launchTextError(
    { flow: named, launchText, starts }: AutomationInput,
    flow: NamedFlow | null,
  ): AutomationErrors["launchText"] {
    if (!takesLaunchText(flow)) {
      return null;
    }
    const text = launchText?.trim() ?? "";
    if (text === "") {
      return fillsOf(starts).launchText === null ? "missing" : null;
    }
    return launchPromptOf(named, text).length > PROMPT_MAX_LENGTH
      ? "too-long"
      : null;
  }

  private flowErrors(
    flow: NamedFlow | null,
    fills: Values,
  ): Pick<AutomationErrors, "flow" | "flowProblem" | "inputs"> {
    if (flow === null) {
      return { flow: null, flowProblem: null, inputs: [] };
    }
    if (flow.kind !== "found") {
      return {
        flow: flow.kind,
        flowProblem: flow.kind === "broken" ? flow.problem : null,
        inputs: [],
      };
    }
    return {
      flow: flow.onCheckout ? "on-checkout" : null,
      flowProblem: null,
      inputs: [...flow.faults, ...this.fillFaults(flow, fills)],
    };
  }

  private fillFaults(
    { inputs }: Extract<NamedFlow, { kind: "found" }>,
    fills: Values,
  ): AutomationInputFault[] {
    return Object.keys(fills).flatMap((name): AutomationInputFault[] => {
      const input = inputs.find((one) => one.name === name) ?? null;
      if (input === null) {
        return [{ name, label: null, kind: "unknown" }];
      }
      return this.eventFills.canFill(input)
        ? []
        : [{ name, label: input.label, kind: "not-for-events" }];
    });
  }

  private async draftOf(
    { name, flow: ref, launchText, starts }: AutomationInput,
    { flow, repo, filled, agent }: CheckedFlow,
  ): Promise<{ draft: AutomationDraft; secrets: Values }> {
    const inputs = flow.kind === "found" ? flow.inputs : [];
    const asked = new Set(inputs.map((input) => input.name));
    const secretNames = new Set(
      inputs.filter(({ secret }) => secret).map((input) => input.name),
    );
    const entries = Object.entries(filled).filter(([input]) =>
      asked.has(input),
    );
    const secrets = entries.filter(([input]) => secretNames.has(input));
    return {
      secrets: Object.fromEntries(secrets),
      draft: {
        name,
        starts,
        flow: { level: ref.level, name: ref.name },
        repo: {
          id: repo.id,
          name: repo.name,
          remote: await this.repos.remoteOf(repo).catch(() => null),
        },
        launchText: takesLaunchText(flow) ? launchText : null,
        agent,
        inputs: {
          values: Object.fromEntries(
            entries.filter(([input]) => !secretNames.has(input)),
          ),
          secrets: secrets.map(([input]) => input),
        },
      },
    };
  }
}
