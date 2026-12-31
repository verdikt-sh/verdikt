import { Inject, Injectable } from "@nestjs/common";
import { leftOf } from "@repo/core/libs/async/versioned-stream";
import type { SyncOutbox } from "@repo/core/libs/sync/sync-outbox";
import type { AnswerBurstResponseDto } from "@repo/core/modules/automation/commands/answer-burst/answer-burst.response.dto";
import type { SavedAutomationResponseDto } from "@repo/core/modules/automation/commands/create-automation/create-automation.response.dto";
import type { RemovedAutomationResponseDto } from "@repo/core/modules/automation/commands/remove-automation/remove-automation.response.dto";
import type { TrustTriggerToolResponseDto } from "@repo/core/modules/automation/commands/trust-trigger-tool/trust-trigger-tool.response.dto";
import {
  OCCURRENCE_REPOSITORY,
  type OccurrencePlace,
  type OccurrenceRepositoryPort,
} from "@repo/core/modules/automation/database/occurrence/occurrence.repository.port";
import type {
  AutomationFlowLevel,
  AutomationOwner,
} from "@repo/core/modules/automation/domain/automation/automation.types";
import type { ScheduleProblem } from "@repo/core/modules/automation/domain/automation/schedule.types";
import type { OccurrenceAggregate } from "@repo/core/modules/automation/domain/occurrence/occurrence.aggregate";
import type { AutomationDetailResponseDto } from "@repo/core/modules/automation/queries/get-automation/get-automation.response.dto";
import type { OccurrenceDetailResponseDto } from "@repo/core/modules/automation/queries/get-occurrence/get-occurrence.response.dto";
import type { AutomationResponseDto } from "@repo/core/modules/automation/queries/list-automations/list-automations.response.dto";
import type {
  OccurrencePageResponseDto,
  OccurrenceResponseDto,
} from "@repo/core/modules/automation/queries/list-occurrences/list-occurrences.response.dto";
import type { RunOfTaskResponseDto } from "@repo/core/modules/automation/queries/list-runs-of-tasks/list-runs-of-tasks.response.dto";
import {
  AutomationChangeService,
  type AutomationSaved,
  type CreateAutomationInput,
  type UpdateAutomationInput,
} from "@repo/core/modules/automation/services/automation-change/automation-change.service";
import { AutomationCheckService } from "@repo/core/modules/automation/services/automation-check/automation-check.service";
import {
  AutomationCopyService,
  type ReceivedAutomations,
} from "@repo/core/modules/automation/services/automation-copy/automation-copy.service";
import {
  type AutomationChange,
  AutomationNoticeService,
  type WatchAutomationsOptions,
} from "@repo/core/modules/automation/services/automation-notice/automation-notice.service";
import { AutomationOutboxService } from "@repo/core/modules/automation/services/automation-outbox/automation-outbox.service";
import { AutomationTurnService } from "@repo/core/modules/automation/services/automation-turn/automation-turn.service";
import { AutomationViewService } from "@repo/core/modules/automation/services/automation-view/automation-view.service";
import {
  OccurrenceArchiveService,
  type UnattendedArchiver,
} from "@repo/core/modules/automation/services/occurrence-archive/occurrence-archive.service";
import {
  OccurrenceCheckService,
  type ShownScript,
} from "@repo/core/modules/automation/services/occurrence-check/occurrence-check.service";
import { OccurrenceCountService } from "@repo/core/modules/automation/services/occurrence-count/occurrence-count.service";
import { OccurrenceLaunchService } from "@repo/core/modules/automation/services/occurrence-launch/occurrence-launch.service";
import { OccurrenceResultService } from "@repo/core/modules/automation/services/occurrence-result/occurrence-result.service";
import { OccurrenceViewService } from "@repo/core/modules/automation/services/occurrence-view/occurrence-view.service";
import { ScheduleFollowService } from "@repo/core/modules/automation/services/schedule-follow/schedule-follow.service";
import { ScheduleService } from "@repo/core/modules/automation/services/schedule/schedule.service";
import { ShownTaskService } from "@repo/core/modules/automation/services/shown-task/shown-task.service";
import {
  type AnswerBurstInput,
  type BurstStart,
  TriggerAnswerService,
  type TrustTriggerToolInput,
} from "@repo/core/modules/automation/services/trigger-answer/trigger-answer.service";
import { TriggerFollowService } from "@repo/core/modules/automation/services/trigger-follow/trigger-follow.service";
import { TriggerQueueService } from "@repo/core/modules/automation/services/trigger-queue/trigger-queue.service";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import type {
  ShownFlowTrust,
  ShownTool,
} from "@repo/core/modules/flow/flow.service";

export { AutomationSavedEvent } from "@repo/core/modules/automation/domain/automation/automation-saved.event";
export { isSettledByTrust } from "@repo/core/modules/automation/domain/trigger-reading/trigger-reading.types";

export type {
  AnswerBurstInput,
  AutomationChange,
  BurstStart,
  CreateAutomationInput,
  ShownScript,
  TrustTriggerToolInput,
  UnattendedArchiver,
  UpdateAutomationInput,
  WatchAutomationsOptions,
};

export const PREVIEWED_RUNS = 3;

export interface ListOccurrencesInput {
  automationId: string;
  after: OccurrencePlace | null;
  limit: number;
}

type AskedByRun = Pick<
  OccurrenceDetailResponseDto,
  "questions" | "tools" | "flowTrusts"
>;

const NOTHING_ASKED: AskedByRun = { questions: [], tools: [], flowTrusts: [] };

export interface ApproveOccurrenceInput {
  id: string;
  shown: readonly ShownScript[];
  shownTools: readonly ShownTool[];
  shownFlowTrusts: readonly ShownFlowTrust[];
}

export interface TurnAutomationInput {
  id: string;
  enabled: boolean;
}

export interface ShownTaskInput {
  taskId: string;
}

export interface FlowAsksInput {
  repoId: string;
  level: AutomationFlowLevel;
  name: string;
}

export interface SchedulePreview {
  problem: ScheduleProblem | null;
  next: Date[];
}

@Injectable()
export class AutomationService {
  public constructor(
    @Inject(OCCURRENCE_REPOSITORY)
    private readonly occurrences: OccurrenceRepositoryPort,
    private readonly changes: AutomationChangeService,
    private readonly turns: AutomationTurnService,
    private readonly checks: AutomationCheckService,
    private readonly notice: AutomationNoticeService,
    private readonly views: AutomationViewService,
    private readonly occurrenceViews: OccurrenceViewService,
    private readonly counts: OccurrenceCountService,
    private readonly launches: OccurrenceLaunchService,
    private readonly startChecks: OccurrenceCheckService,
    private readonly results: OccurrenceResultService,
    private readonly archives: OccurrenceArchiveService,
    private readonly shown: ShownTaskService,
    private readonly schedule: ScheduleService,
    private readonly follow: ScheduleFollowService,
    private readonly triggers: TriggerFollowService,
    private readonly answers: TriggerAnswerService,
    private readonly queue: TriggerQueueService,
    private readonly outbox: AutomationOutboxService,
    private readonly copies: AutomationCopyService,
    private readonly clock: ClockService,
  ) {}

  public archiveRunsWith(archiver: UnattendedArchiver): void {
    this.archives.archiveWith(archiver);
  }

  public async recovered(): Promise<void> {
    this.shown.expectWindows(() => {
      void this.archives.archiveFinished();
    });
    await this.archives.noteArchivedUnseen();
    try {
      await this.results.settleUnsettled();
    } finally {
      const left = await this.launches.leftStarting();
      const launched = Promise.all(
        left.map((occurrence) => this.launches.launch(occurrence)),
      );
      await Promise.all([
        this.follow.start(),
        this.triggers.start(),
        this.queue.start(),
      ]);
      await launched;
    }
  }

  public async *watchShownTask(
    { taskId }: ShownTaskInput,
    { signal }: WatchAutomationsOptions,
  ): AsyncGenerator<ShownTaskInput> {
    this.shown.shown(taskId);
    try {
      yield { taskId };
      await leftOf(signal);
    } finally {
      this.shown.left(taskId, () => {
        void this.archives.archiveFinished({
          automationIds: [],
          taskIds: [taskId],
        });
      });
    }
  }

  public async woke(): Promise<void> {
    await Promise.all([this.follow.woke(), this.triggers.woke()]);
  }

  public watch(
    options: WatchAutomationsOptions,
  ): AsyncGenerator<AutomationChange> {
    return this.notice.watch(options);
  }

  public syncOutboxes(): readonly SyncOutbox[] {
    return [this.outbox];
  }

  public async receive(received: ReceivedAutomations): Promise<void> {
    await this.copies.receive(received);
    void this.follow.look();
    void this.triggers.follow();
  }

  public async leaveOrganisation(
    orgId: string,
    personal: AutomationOwner,
  ): Promise<void> {
    await this.copies.leaveOrganisation(orgId, personal);
    void this.follow.look();
    void this.triggers.follow();
  }

  public list(orgId: string | null): Promise<AutomationResponseDto[]> {
    return this.views.list(orgId);
  }

  public get(id: string): Promise<AutomationDetailResponseDto | null> {
    return this.views.get(id);
  }

  public async create(
    input: CreateAutomationInput,
  ): Promise<SavedAutomationResponseDto> {
    const saved = await this.changes.create(input);
    void this.follow.look();
    void this.triggers.follow();
    return this.savedView(saved);
  }

  public async update(
    input: UpdateAutomationInput,
  ): Promise<SavedAutomationResponseDto> {
    const saved = await this.changes.update(input);
    void this.follow.look();
    void this.triggers.lookNow(input.id);
    return this.savedView(saved);
  }

  public async turn({
    id,
    enabled,
  }: TurnAutomationInput): Promise<AutomationDetailResponseDto | null> {
    await this.changes.turn(id, enabled);
    void this.follow.look();
    void this.triggers.follow();
    return this.views.get(id);
  }

  public async lookNow(
    id: string,
  ): Promise<AutomationDetailResponseDto | null> {
    await this.turns.live(id);
    await this.triggers.lookNow(id);
    return this.views.get(id);
  }

  public async resume(id: string): Promise<AutomationDetailResponseDto | null> {
    await this.answers.resume(id);
    return this.views.get(id);
  }

  public async answerBurst(
    input: AnswerBurstInput,
  ): Promise<AnswerBurstResponseDto> {
    const queued = await this.answers.answerBurst(input);
    return {
      outcome: queued === null ? "gone" : "answered",
      queued: queued ?? 0,
      automation: await this.views.get(input.id),
    };
  }

  public trustTool(
    input: TrustTriggerToolInput,
  ): Promise<TrustTriggerToolResponseDto> {
    return this.answers.trustTool(input);
  }

  public async remove(id: string): Promise<RemovedAutomationResponseDto> {
    await this.changes.remove(id);
    return { id };
  }

  public async runNow(id: string): Promise<OccurrenceResponseDto | null> {
    return this.viewOf(await this.launches.runNow(id));
  }

  public async approve({
    id,
    shown,
    shownTools,
    shownFlowTrusts,
  }: ApproveOccurrenceInput): Promise<OccurrenceResponseDto | null> {
    return this.viewOf(
      await this.launches.approve(id, {
        scripts: shown,
        tools: shownTools,
        flowTrusts: shownFlowTrusts,
      }),
    );
  }

  public async skip(id: string): Promise<OccurrenceResponseDto | null> {
    return this.viewOf(await this.launches.skip(id));
  }

  public async listOccurrences({
    automationId,
    after,
    limit,
  }: ListOccurrencesInput): Promise<OccurrencePageResponseDto> {
    const [found, total] = await Promise.all([
      this.occurrences.findPage(automationId, { after, limit: limit + 1 }),
      this.counts.listedOf(automationId),
    ]);
    const page = found.slice(0, limit);
    const last = page.at(-1) ?? null;
    return {
      occurrences: await this.occurrenceViews.of(page),
      total,
      next:
        found.length > limit && last !== null
          ? { namedAt: last.namedAt, id: last.id }
          : null,
    };
  }

  public async getOccurrence(
    id: string,
  ): Promise<OccurrenceDetailResponseDto | null> {
    const occurrence = await this.occurrences.getById(id);
    const view = await this.viewOf(occurrence);
    if (occurrence === null || view === null) {
      return null;
    }
    return { ...view, ...(await this.questionsOf(occurrence)) };
  }

  public runsOfTasks(
    taskIds: readonly string[],
  ): Promise<RunOfTaskResponseDto[]> {
    return this.views.runsOfTasks(taskIds);
  }

  public preview(cron: string): SchedulePreview {
    const problem = this.schedule.problemOf(cron);
    return {
      problem,
      next:
        problem === null
          ? this.schedule.next(cron, {
              after: this.clock.now(),
              count: PREVIEWED_RUNS,
            })
          : [],
    };
  }

  public flowAsks(input: FlowAsksInput): Promise<number | null> {
    return this.checks.asksAt(input);
  }

  private async questionsOf(
    occurrence: OccurrenceAggregate,
  ): Promise<AskedByRun> {
    if (occurrence.state !== "held") {
      return NOTHING_ASKED;
    }
    const check = await this.startChecks.of(
      occurrence,
      await this.turns.live(occurrence.automationId),
    );
    return check.kind === "held"
      ? {
          questions: check.questions,
          tools: check.tools,
          flowTrusts: check.flowTrusts,
        }
      : NOTHING_ASKED;
  }

  private async viewOf(
    occurrence: OccurrenceAggregate | null,
  ): Promise<OccurrenceResponseDto | null> {
    const [view = null] =
      occurrence === null ? [] : await this.occurrenceViews.of([occurrence]);
    return view;
  }

  private async savedView({
    saved,
    errors,
  }: AutomationSaved): Promise<SavedAutomationResponseDto> {
    return {
      automation: saved === null ? null : await this.views.get(saved),
      errors,
    };
  }
}
