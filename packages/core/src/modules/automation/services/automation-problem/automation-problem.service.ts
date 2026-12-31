import { Inject, Injectable, type OnModuleInit } from "@nestjs/common";
import {
  OCCURRENCE_REPOSITORY,
  type OccurrenceRepositoryPort,
} from "@repo/core/modules/automation/database/occurrence/occurrence.repository.port";
import {
  TRIGGER_READING_REPOSITORY,
  type TriggerReadingRepositoryPort,
} from "@repo/core/modules/automation/database/trigger-reading/trigger-reading.repository.port";
import type { AutomationAggregate } from "@repo/core/modules/automation/domain/automation/automation.aggregate";
import type { AutomationPause } from "@repo/core/modules/automation/domain/automation/automation.types";
import type { OccurrenceAggregate } from "@repo/core/modules/automation/domain/occurrence/occurrence.aggregate";
import type { OccurrenceHold } from "@repo/core/modules/automation/domain/occurrence/occurrence.types";
import {
  AutomationProblemDomainService,
  type StoppedTrigger,
} from "@repo/core/modules/automation/domain/services/automation-problem/automation-problem.domain-service";
import type { TriggerReadingAggregate } from "@repo/core/modules/automation/domain/trigger-reading/trigger-reading.aggregate";
import type { TriggerStop } from "@repo/core/modules/automation/domain/trigger-reading/trigger-reading.types";
import { FlowService } from "@repo/core/modules/flow/flow.service";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import {
  NotificationService,
  type EndedRun,
  type QuietTaskSource,
} from "@repo/core/modules/notification/notification.service";
import { ToolService } from "@repo/core/modules/tool/tool.service";

export interface OccurrencesChanged {
  occurrences: readonly OccurrenceAggregate[];
  heldBefore: ReadonlyMap<string, OccurrenceHold | null>;
}

export type TriggerStopped = Pick<StoppedTrigger, "stop" | "problem" | "asked">;

export interface TriggerLooked {
  reading: TriggerReadingAggregate;
  toldBefore: Date | null;
  asked: number;
}

@Injectable()
export class AutomationProblemService implements OnModuleInit, QuietTaskSource {
  readonly #tried = new Map<string, OccurrenceHold>();
  readonly #resumed = new Map<string, TriggerStop>();
  private readonly logger: LoggerPort;

  public constructor(
    @Inject(OCCURRENCE_REPOSITORY)
    private readonly occurrences: OccurrenceRepositoryPort,
    @Inject(TRIGGER_READING_REPOSITORY)
    private readonly readings: TriggerReadingRepositoryPort,
    private readonly problems: AutomationProblemDomainService,
    private readonly notifications: NotificationService,
    private readonly flows: FlowService,
    private readonly tools: ToolService,
    logging: LoggingService,
  ) {
    this.logger = logging.child({ context: "automation" });
  }

  public onModuleInit(): void {
    this.notifications.answerQuietTasksWith(this);
  }

  public async isQuiet({ taskId, runId }: EndedRun): Promise<boolean> {
    const [occurrence] = await this.occurrences.findOfTasks([taskId]);
    if (occurrence === undefined || occurrence.trigger === "manual") {
      return false;
    }
    const runs = await this.flows.taskRuns([taskId]);
    return !runs.some((run) => run.runId === runId && run.number > 1);
  }

  public async automationChanged(
    automation: AutomationAggregate,
    before: AutomationPause | null,
  ): Promise<void> {
    await this.logged(async () => {
      const { id, pause } = automation;
      const target = { kind: "automation", automationId: id } as const;
      if (automation.isDeleted()) {
        this.#resumed.delete(id);
        await this.notifications.automationRemoved(id);
        return;
      }
      if (!(await this.hasTriggerProblem(automation))) {
        await this.notifications.automationTriggerSettled(id);
      }
      if (pause === null || !automation.enabled) {
        await this.notifications.automationProblemSettled(target);
        return;
      }
      if (this.problems.isNewPause(pause, before)) {
        await this.notifications.automationProblemSettled(target);
        await this.notifications.tellAutomationProblem({
          target,
          automation: automation.name,
          ...this.problems.pauseWords(automation, pause),
        });
      }
    });
  }

  public async triggerLooked(
    automation: AutomationAggregate,
    { reading, toldBefore, asked }: TriggerLooked,
  ): Promise<void> {
    const { stop, failure, problem, toldAt } = reading;
    if (stop !== null) {
      await this.triggerStopped(automation, { stop, problem, asked });
      return;
    }
    if (failure === null) {
      this.#resumed.delete(automation.id);
    }
    const tool = this.toolOf(automation);
    if (tool === null || toldAt?.getTime() === toldBefore?.getTime()) {
      return;
    }
    await this.logged(() =>
      toldAt === null
        ? this.notifications.automationTriggerSettled(automation.id)
        : this.notifications.tellAutomationTrigger({
            automationId: automation.id,
            automation: automation.name,
            ...this.problems.brokenWords(tool, problem),
          }),
    );
  }

  public async triggerStopped(
    automation: AutomationAggregate,
    { stop, problem, asked }: TriggerStopped,
  ): Promise<void> {
    await this.logged(async () => {
      const { id, name } = automation;
      const resumed = this.#resumed.get(id) ?? null;
      this.#resumed.delete(id);
      const tool = this.toolOf(automation);
      if (tool === null || !this.problems.isNewStop(stop, resumed)) {
        return;
      }
      const secrets =
        stop === "key-refused"
          ? ((
              await this.tools.triggerTool({ level: "personal", name: tool })
            )?.secrets.map(({ name: secret }) => secret) ?? [])
          : [];
      await this.notifications.tellAutomationTrigger({
        automationId: id,
        automation: name,
        ...this.problems.stopWords({ stop, tool, secrets, problem, asked }),
      });
    });
  }

  public async triggerResumed(id: string, stop: TriggerStop): Promise<void> {
    this.#resumed.set(id, stop);
    await this.logged(() => this.notifications.automationTriggerSettled(id));
  }

  public async occurrencesMissed(
    occurrences: readonly OccurrenceAggregate[],
  ): Promise<void> {
    await this.logged(async () => {
      for (const {
        automationId,
        automationName,
        missed,
        lateReason,
      } of occurrences) {
        if (missed !== null) {
          await this.notifications.tellAutomationMissed({
            automationId,
            automation: automationName,
            ...this.problems.missedWords(missed, lateReason),
          });
        }
      }
    });
  }

  public async occurrencesChanged({
    occurrences,
    heldBefore,
  }: OccurrencesChanged): Promise<void> {
    await this.logged(async () => {
      this.rememberTried({ occurrences, heldBefore });
      const held = occurrences.find(({ state }) => state === "held");
      if (held !== undefined) {
        if (!heldBefore.has(held.id)) {
          await this.tellHeld(held);
        }
        return;
      }
      const [left] = occurrences.filter(({ id }) => heldBefore.has(id));
      if (left !== undefined) {
        await this.notifications.automationProblemSettled(this.targetOf(left));
      }
    });
  }

  private async hasTriggerProblem(
    automation: AutomationAggregate,
  ): Promise<boolean> {
    if (automation.followedTrigger === null) {
      return false;
    }
    const reading = await this.readings.getById(automation.id);
    return (
      reading !== null && (reading.stop !== null || reading.toldAt !== null)
    );
  }

  private toolOf({ starts }: AutomationAggregate): string | null {
    return starts.kind === "tool" ? starts.tool.name : null;
  }

  private rememberTried({ occurrences, heldBefore }: OccurrencesChanged): void {
    for (const { id, state, isApproved } of occurrences) {
      const hold = heldBefore.get(id) ?? null;
      if (state === "starting" && isApproved && hold !== null) {
        this.#tried.set(id, hold);
      } else if (state === "started" || state === "skipped") {
        this.#tried.delete(id);
      }
    }
  }

  private async tellHeld(occurrence: OccurrenceAggregate): Promise<void> {
    const { hold } = occurrence;
    if (hold === null || !(await this.isNews(occurrence, hold))) {
      return;
    }
    const target = this.targetOf(occurrence);
    await this.notifications.automationProblemSettled(target);
    await this.notifications.tellAutomationProblem({
      target,
      automation: occurrence.automationName,
      ...this.problems.holdWords(hold),
    });
  }

  private async isNews(
    occurrence: OccurrenceAggregate,
    hold: OccurrenceHold,
  ): Promise<boolean> {
    if (!occurrence.isApproved) {
      const last = await this.occurrences.findLastTried(occurrence);
      return this.problems.isNewHold(hold, last?.hold ?? null);
    }
    const tried = this.#tried.get(occurrence.id) ?? null;
    this.#tried.delete(occurrence.id);
    return hold.reason === "scripts" || this.problems.isNewHold(hold, tried);
  }

  private targetOf({ id, automationId }: OccurrenceAggregate) {
    return { kind: "held-run", automationId, occurrenceId: id } as const;
  }

  private async logged(work: () => Promise<void>): Promise<void> {
    try {
      await work();
    } catch (error) {
      this.logger.warn("a problem of an automation could not be told", {
        err: error,
      });
    }
  }
}
