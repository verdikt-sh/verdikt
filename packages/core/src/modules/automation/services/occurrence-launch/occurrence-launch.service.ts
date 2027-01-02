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
import { AutomationNeedsEventException } from "@repo/core/modules/automation/domain/automation/automation.exceptions";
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
import {
  OccurrenceCheckService,
  type ShownToApprove,
} from "@repo/core/modules/automation/services/occurrence-check/occurrence-check.service";
import { OccurrenceResultService } from "@repo/core/modules/automation/services/occurrence-result/occurrence-result.service";
import { RunPlaceService } from "@repo/core/modules/automation/services/run-place/run-place.service";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import { FlowSecretService } from "@repo/core/modules/flow-secret/flow-secret.service";
import { FlowService } from "@repo/core/modules/flow/flow.service";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import { PreferenceService } from "@repo/core/modules/preference/preference.service";
import { RepoService } from "@repo/core/modules/repo/repo.service";
import { TaskService } from "@repo/core/modules/task/task.service";

const PROBLEM_LENGTH = 500;

interface StartInput {
  automation: AutomationAggregate;
  launch: AutomationLaunch;
}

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
    private readonly startChecks: OccurrenceCheckService,
    private readonly places: RunPlaceService,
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
    if (await this.checks.needsEvent(automation)) {
      throw new AutomationNeedsEventException(
        "This automation takes something its flow needs from an event, so it cannot run without one.",
        { metadata: { id: automationId } },
      );
    }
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

  public async launch({
    id,
    automationId,
  }: Pick<OccurrenceAggregate, "id" | "automationId">): Promise<void> {
    await this.#launches
      .run(automationId, async () => {
        const occurrence = await this.occurrences.getById(id);
        if (occurrence?.state !== "starting") {
          return;
        }
        try {
          await this.launched(occurrence);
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
      await this.startChecks.trust(held, { automation, shown });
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
    const waiting = await this.occurrences.getById(id);
    return waiting === null
      ? null
      : this.turns.changeOccurrence(waiting, (now) =>
          now.setAside(this.clock.now()),
        );
  }

  private async launched(occurrence: OccurrenceAggregate): Promise<void> {
    if (await this.hasTask(occurrence)) {
      await this.started(occurrence);
      return;
    }
    const automation = await this.present(occurrence.automationId);
    if (automation === null || this.isLeft(occurrence, automation)) {
      await this.skipped(occurrence, "by-you");
      return;
    }
    if (!occurrence.isApproved && (await this.mustWait(occurrence))) {
      await this.notNow(occurrence, "still-working");
      return;
    }
    const repo = await this.checks.repoOf(automation.repo.id);
    if (repo !== null) {
      await this.repos.freshStart(repo, null);
    }
    if (await this.changedSince(automation)) {
      await this.launched(occurrence);
      return;
    }
    const check = await this.startChecks.of(occurrence, automation);
    if (await this.changedSince(automation)) {
      await this.launched(occurrence);
      return;
    }
    if (check.kind === "paused") {
      await this.pausedAs(automation, check.pause);
      await this.notNow(occurrence, "paused");
      return;
    }
    await this.pausedAs(automation, null);
    if (check.kind === "unfit") {
      await this.skipped(occurrence, "unfit");
      return;
    }
    if (check.kind === "held") {
      await this.held(occurrence, check.hold);
      return;
    }
    await this.start(occurrence, { automation, launch: check.launch });
  }

  private async start(
    occurrence: OccurrenceAggregate,
    { automation, launch: { ask, choice, nowSecret } }: StartInput,
  ): Promise<void> {
    if (ask.inputs !== null && nowSecret.length > 0) {
      await this.hide(automation, { inputs: ask.inputs, nowSecret });
    }
    if (await this.changedSince(automation)) {
      await this.launched(occurrence);
      return;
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
        title: await this.startChecks.titleOf(occurrence),
        outside: ask.outside ?? null,
        permissionCap: ask.permissionCap ?? null,
      },
    );
    await this.started(occurrence);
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

  private isLeft(
    { trigger, isApproved }: OccurrenceAggregate,
    { runsHere, followedTrigger }: AutomationAggregate,
  ): boolean {
    switch (trigger) {
      case "manual":
        return false;
      case "event":
        return !runsHere || (!isApproved && followedTrigger === null);
      case "schedule":
      case "catch-up":
      default:
        return !runsHere;
    }
  }

  private mustWait({
    id,
    automationId,
    eventId,
  }: OccurrenceAggregate): Promise<boolean> {
    return eventId === null
      ? this.places.stillWorks(automationId)
      : this.places.isTaken(automationId, { except: id });
  }

  private async changedSince(read: AutomationAggregate): Promise<boolean> {
    return (await this.present(read.id))?.isAsRead(read) !== true;
  }

  private async hasTask({
    taskId,
  }: Pick<OccurrenceAggregate, "taskId">): Promise<boolean> {
    return (await this.tasks.ownerOf(taskId)) !== null;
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
      if (automation === null || this.isLeft(now, automation)) {
        now.setAside(at);
      } else if (
        others.some(
          (other) => this.areRivals(other, now) && other.isNewerThan(now),
        )
      ) {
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
      if (this.areRivals(other, by) && !other.isNewerThan(by)) {
        other.skipped("replaced", at);
      }
    }
  }

  private areRivals(
    one: OccurrenceAggregate,
    other: OccurrenceAggregate,
  ): boolean {
    return one.eventId === null && other.eventId === null;
  }

  private async notNow(
    occurrence: OccurrenceAggregate,
    reason: SkipReason,
  ): Promise<void> {
    await this.turns.changeOccurrence(occurrence, async (now) => {
      const at = this.clock.now();
      const automation = await this.present(now.automationId);
      if (now.eventId === null) {
        now.skipped(reason, at);
      } else if ((automation?.followedTrigger ?? null) === null) {
        now.skipped("by-you", at);
      } else {
        now.waitsAgain(at);
      }
      return true;
    });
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
