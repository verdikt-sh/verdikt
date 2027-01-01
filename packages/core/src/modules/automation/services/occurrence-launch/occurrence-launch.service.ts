import { randomUUID } from "node:crypto";

import { Inject, Injectable } from "@nestjs/common";
import { KeyedQueue } from "@repo/core/libs/async/keyed-queue";
import { uuidV7 } from "@repo/core/libs/ids/uuid-v7";
import {
  AUTOMATION_REPOSITORY,
  type AutomationRepositoryPort,
} from "@repo/core/modules/automation/database/automation/automation.repository.port";
import {
  OCCURRENCE_REPOSITORY,
  type OccurrenceRepositoryPort,
} from "@repo/core/modules/automation/database/occurrence/occurrence.repository.port";
import type { AutomationAggregate } from "@repo/core/modules/automation/domain/automation/automation.aggregate";
import type { AutomationPause } from "@repo/core/modules/automation/domain/automation/automation.types";
import { OccurrenceAggregate } from "@repo/core/modules/automation/domain/occurrence/occurrence.aggregate";
import {
  NOTHING_HELD,
  type OccurrenceHold,
  type SkipReason,
} from "@repo/core/modules/automation/domain/occurrence/occurrence.types";
import {
  AutomationCheckService,
  type AutomationLaunch,
  type LaunchAsk,
} from "@repo/core/modules/automation/services/automation-check/automation-check.service";
import { AutomationNoticeService } from "@repo/core/modules/automation/services/automation-notice/automation-notice.service";
import { AutomationTurnService } from "@repo/core/modules/automation/services/automation-turn/automation-turn.service";
import { OccurrenceResultService } from "@repo/core/modules/automation/services/occurrence-result/occurrence-result.service";
import { OccurrenceViewService } from "@repo/core/modules/automation/services/occurrence-view/occurrence-view.service";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import { FlowSecretService } from "@repo/core/modules/flow-secret/flow-secret.service";
import {
  FlowService,
  type ShownFlowTrust,
  type ShownTool,
} from "@repo/core/modules/flow/flow.service";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import { PreferenceService } from "@repo/core/modules/preference/preference.service";
import {
  RepoService,
  type RepoView,
} from "@repo/core/modules/repo/repo.service";
import { TaskService } from "@repo/core/modules/task/task.service";
import { automationRunTitle } from "@repo/sdk/automation-title";

const PROBLEM_LENGTH = 500;

export interface ShownScript {
  root: string;
  script: string;
  fingerprint: string;
}

export interface ShownToApprove {
  scripts: readonly ShownScript[];
  tools: readonly ShownTool[];
  flowTrusts: readonly ShownFlowTrust[];
}

export interface LaunchLine {
  fetched: (fetch: () => Promise<boolean>) => Promise<void>;
  inTurn: <Result>(work: () => Promise<Result>) => Promise<Result | null>;
}

interface StartInput {
  automation: AutomationAggregate;
  launch: AutomationLaunch;
}

interface FetchedLaunch {
  automation: AutomationAggregate;
  repo: RepoView | null;
}

type LaunchOutcome = "settled" | "changed";

const ALONE: LaunchLine = {
  fetched: async (fetch) => {
    if (!(await fetch())) {
      await fetch();
    }
  },
  inTurn: (work) => work(),
};

@Injectable()
export class OccurrenceLaunchService {
  readonly #launches = new KeyedQueue();
  private readonly logger: LoggerPort;

  public constructor(
    @Inject(AUTOMATION_REPOSITORY)
    private readonly automations: AutomationRepositoryPort,
    @Inject(OCCURRENCE_REPOSITORY)
    private readonly occurrences: OccurrenceRepositoryPort,
    private readonly turns: AutomationTurnService,
    private readonly checks: AutomationCheckService,
    private readonly views: OccurrenceViewService,
    private readonly results: OccurrenceResultService,
    private readonly notice: AutomationNoticeService,
    private readonly repos: RepoService,
    private readonly flows: FlowService,
    private readonly flowSecrets: FlowSecretService,
    private readonly tasks: TaskService,
    private readonly preferences: PreferenceService,
    private readonly clock: ClockService,
    logging: LoggingService,
  ) {
    this.logger = logging.child({ context: "automation" });
  }

  public async runNow(automationId: string): Promise<OccurrenceAggregate> {
    const automation = await this.turns.live(automationId);
    const at = this.clock.now();
    const occurrence = OccurrenceAggregate.reserve({
      id: uuidV7(at),
      taskId: uuidV7(at),
      automation,
      trigger: "manual",
      scheduledFor: null,
      lateReason: null,
      namedAt: at,
      at,
    });
    await this.occurrences.save(occurrence);
    this.notice.changed(automationId);
    void this.launch(occurrence);
    return occurrence;
  }

  public async leftStarting(): Promise<OccurrenceAggregate[]> {
    try {
      return await this.occurrences.findStarting();
    } catch (error) {
      this.logger.error("the runs of automations could not be taken up again", {
        err: error,
      });
      return [];
    }
  }

  public async launch(
    { id, automationId }: Pick<OccurrenceAggregate, "id" | "automationId">,
    line: LaunchLine = ALONE,
  ): Promise<void> {
    await this.#launches
      .run(automationId, async () => {
        const occurrence = await this.occurrences.getById(id);
        if (occurrence?.state !== "starting") {
          return;
        }
        try {
          await this.launched(occurrence, line);
        } catch (error) {
          await this.failed(occurrence, error);
        }
      })
      .catch((error: unknown) => {
        this.logger.error("a run of an automation could not be launched", {
          err: error,
          occurrenceId: id,
        });
      });
  }

  public async approve(
    id: string,
    shown: ShownToApprove,
  ): Promise<OccurrenceAggregate | null> {
    const held = await this.occurrences.getById(id);
    if (held?.state !== "held") {
      return held;
    }
    const automation = await this.present(held.automationId);
    if (automation === null) {
      return held;
    }
    if (
      shown.scripts.length + shown.tools.length + shown.flowTrusts.length >
      0
    ) {
      await this.trust(automation, shown);
    }
    const occurrence = await this.turns.changeOccurrence(held, (now) =>
      now.approve(this.clock.now()),
    );
    if (occurrence?.state === "starting") {
      void this.launch(occurrence);
    }
    return occurrence;
  }

  public async skip(id: string): Promise<OccurrenceAggregate | null> {
    const held = await this.occurrences.getById(id);
    return held === null
      ? null
      : this.turns.changeOccurrence(held, (now) =>
          now.setAside(this.clock.now()),
        );
  }

  private async trust(
    automation: AutomationAggregate,
    shown: ShownToApprove,
  ): Promise<void> {
    const check = await this.checks.of(
      automation,
      await this.checks.repoOf(automation.repo.id),
    );
    if (check.kind !== "held" || check.ask === null) {
      return;
    }
    const questions = check.questions.filter((question) =>
      shown.scripts.some(
        ({ root, script, fingerprint }) =>
          root === question.root &&
          script === question.script &&
          fingerprint === question.fingerprint,
      ),
    );
    const tools = check.tools.filter((tool) =>
      shown.tools.some(
        ({ name, fingerprint }) =>
          name === tool.name && fingerprint === tool.fingerprint,
      ),
    );
    const flowTrusts = check.flowTrusts.filter((trust) =>
      shown.flowTrusts.some(
        ({ flow, fingerprint }) =>
          flow === trust.flow && fingerprint === trust.fingerprint,
      ),
    );
    if (questions.length + tools.length + flowTrusts.length > 0) {
      await this.flows.trust({ ...check.ask, questions, tools, flowTrusts });
    }
  }

  private async launched(
    occurrence: OccurrenceAggregate,
    line: LaunchLine,
  ): Promise<void> {
    if (await this.hasTask(occurrence)) {
      await this.started(occurrence);
      return;
    }
    const automation = await this.present(occurrence.automationId);
    if (automation === null || this.isLeftElsewhere(occurrence, automation)) {
      await this.skipped(occurrence, "by-you");
      return;
    }
    if (!occurrence.isApproved && (await this.stillWorks(occurrence))) {
      await this.skipped(occurrence, "still-working");
      return;
    }
    const repo = await this.checks.repoOf(automation.repo.id);
    if (repo !== null) {
      await line.fetched(() => this.repos.freshStart(repo, repo.startRef));
    }
    const outcome = await line.inTurn(() =>
      this.launchedFetched(occurrence, { automation, repo }),
    );
    if (outcome === "changed") {
      await this.launched(occurrence, line);
    }
  }

  private async launchedFetched(
    occurrence: OccurrenceAggregate,
    { automation, repo }: FetchedLaunch,
  ): Promise<LaunchOutcome> {
    if (await this.changedSince(automation)) {
      return "changed";
    }
    const check = await this.checks.of(automation, repo);
    if (await this.changedSince(automation)) {
      return "changed";
    }
    if (check.kind === "paused") {
      await this.pausedAs(automation, check.pause);
      await this.skipped(occurrence, "paused");
      return "settled";
    }
    await this.pausedAs(automation, null);
    if (check.kind === "held") {
      await this.held(occurrence, check.hold);
      return "settled";
    }
    return this.start(occurrence, { automation, launch: check.launch });
  }

  private async start(
    occurrence: OccurrenceAggregate,
    { automation, launch: { ask, choice, nowSecret } }: StartInput,
  ): Promise<LaunchOutcome> {
    if (ask.inputs !== null && nowSecret.length > 0) {
      await this.hide(automation, { inputs: ask.inputs, nowSecret });
    }
    if (await this.changedSince(automation)) {
      return "changed";
    }
    const attached = await this.preferences.attachedOrganisations();
    await this.tasks.create(
      {
        id: occurrence.taskId,
        prompt: ask.prompt,
        inputs: ask.inputs,
        repoId: ask.repoId,
        startRef: ask.startRef,
        orgId: this.tasks.spaceOf(automation.orgId, attached),
        from: "base",
        labels: [],
        withoutTools: [],
        askToolsOf: [],
        stepsAgent: ask.stepsAgent ?? null,
        session: {
          id: randomUUID(),
          agent: null,
          model: choice.model,
          effort: choice.effort,
          permissionMode: choice.permissionMode,
          fastMode: choice.fastMode,
        },
      },
      {
        title: automationRunTitle(
          occurrence.automationName,
          occurrence.namedAt,
        ),
        startFetched: true,
      },
    );
    await this.started(occurrence);
    return "settled";
  }

  private async failed(
    occurrence: OccurrenceAggregate,
    error: unknown,
  ): Promise<void> {
    if (await this.hasTask(occurrence)) {
      await this.started(occurrence);
      return;
    }
    const message = error instanceof Error ? error.message : String(error);
    const problem = this.flowSecrets.maskText(message).slice(0, PROBLEM_LENGTH);
    this.logger.warn("a run of an automation did not start", {
      problem,
      occurrenceId: occurrence.id,
    });
    await this.flows.forgetRunsOf(occurrence.taskId);
    const { id, automationId } = occurrence;
    await this.held(
      { id, automationId, taskId: uuidV7(this.clock.now()) },
      { ...NOTHING_HELD, reason: "error", problem },
    );
  }

  private async hide(
    automation: AutomationAggregate,
    {
      inputs,
      nowSecret,
    }: {
      inputs: NonNullable<LaunchAsk["inputs"]>;
      nowSecret: readonly string[];
    },
  ): Promise<void> {
    const names = new Set([...automation.inputs.secrets, ...nowSecret]);
    await this.turns.change(automation.id, async (now) => {
      if (!now.isAsRead(automation)) {
        return false;
      }
      const kept = await this.flowSecrets.keepInputs(
        automation.id,
        Object.fromEntries(
          Object.entries(inputs).filter(([name]) => names.has(name)),
        ),
      );
      if (kept) {
        now.hidden(nowSecret, this.clock.now());
      }
      return kept;
    });
  }

  private async present(id: string): Promise<AutomationAggregate | null> {
    const automation = await this.automations.getById(id);
    return automation === null || automation.isDeleted() ? null : automation;
  }

  private isLeftElsewhere(
    { trigger }: OccurrenceAggregate,
    { runsHere }: AutomationAggregate,
  ): boolean {
    return !runsHere && trigger !== "manual";
  }

  private async changedSince(read: AutomationAggregate): Promise<boolean> {
    return (await this.present(read.id))?.isAsRead(read) !== true;
  }

  private async hasTask({
    taskId,
  }: Pick<OccurrenceAggregate, "taskId">): Promise<boolean> {
    return (await this.tasks.ownerOf(taskId)) !== null;
  }

  private async stillWorks({
    automationId,
  }: OccurrenceAggregate): Promise<boolean> {
    const unsettled = await this.occurrences.findUnsettledOf(automationId);
    const states = await this.views.statesOf(unsettled);
    return [...states.values()].some(({ status }) => status === "working");
  }

  private async pausedAs(
    read: AutomationAggregate,
    pause: AutomationPause | null,
  ): Promise<void> {
    await this.turns.change(read.id, (automation) =>
      automation.isAsRead(read)
        ? automation.paused(pause, this.clock.now())
        : false,
    );
  }

  private async started(occurrence: OccurrenceAggregate): Promise<void> {
    await this.turns.changeOccurrence(occurrence, (now, others) => {
      const at = this.clock.now();
      now.started(at);
      this.replace(others, { by: now, at });
      return true;
    });
    await this.results.settleOf(occurrence.taskId);
  }

  private async held(
    occurrence: Pick<OccurrenceAggregate, "id" | "automationId" | "taskId">,
    hold: OccurrenceHold,
  ): Promise<void> {
    await this.turns.changeOccurrence(occurrence, async (now, others) => {
      const at = this.clock.now();
      now.reservedAgain(occurrence.taskId);
      now.held(hold, at);
      const automation = await this.present(now.automationId);
      if (automation === null || this.isLeftElsewhere(now, automation)) {
        now.setAside(at);
      } else if (others.some((other) => other.isNewerThan(now))) {
        now.skipped("replaced", at);
      } else {
        this.replace(others, { by: now, at });
      }
      return true;
    });
  }

  private replace(
    others: readonly OccurrenceAggregate[],
    { by, at }: { by: OccurrenceAggregate; at: Date },
  ): void {
    for (const other of others) {
      if (!other.isNewerThan(by)) {
        other.skipped("replaced", at);
      }
    }
  }

  private async skipped(
    occurrence: OccurrenceAggregate,
    reason: SkipReason,
  ): Promise<void> {
    await this.turns.changeOccurrence(occurrence, (now) => {
      now.skipped(reason, this.clock.now());
      return true;
    });
  }
}
