import { randomUUID } from "node:crypto";

import { Inject, Injectable } from "@nestjs/common";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import {
  FLOW_RUN_REPOSITORY,
  type FlowRunRepositoryPort,
} from "@repo/core/modules/flow/database/flow-run/flow-run.repository.port";
import type { Answerer } from "@repo/core/modules/flow/domain/flow/answerer.types";
import type { StepTarget } from "@repo/core/modules/flow/domain/flow/flow.types";
import {
  CONFIRM_CHOICES,
  FlowRunNoticeService,
} from "@repo/core/modules/flow/services/flow-run-notice/flow-run-notice.service";
import { FlowRunQueueService } from "@repo/core/modules/flow/services/flow-run-queue/flow-run-queue.service";
import { FlowRunViewService } from "@repo/core/modules/flow/services/flow-run-view/flow-run-view.service";
import { FlowScriptStepService } from "@repo/core/modules/flow/services/flow-script-step/flow-script-step.service";
import type { StepRunInput } from "@repo/core/modules/flow/services/flow-step-output/flow-step-output.service";
import { FlowTaskTurnService } from "@repo/core/modules/flow/services/flow-task-turn/flow-task-turn.service";
import { FlowToolAskService } from "@repo/core/modules/flow/services/flow-tool-ask/flow-tool-ask.service";

export interface AnsweredStepInput extends StepRunInput {
  answerer: Answerer;
}

export interface AnswerStepInput extends AnsweredStepInput {
  answer: string;
  fields: Readonly<Record<string, string>>;
}

export interface RelayedAnswerInput extends AnsweredStepInput {
  choice: string;
}

export type RelayOutcome = "answered" | "closed" | "unknown-choice";

@Injectable()
export class FlowStepAnswerService {
  public constructor(
    @Inject(FLOW_RUN_REPOSITORY) private readonly runs: FlowRunRepositoryPort,
    private readonly scriptSteps: FlowScriptStepService,
    private readonly notice: FlowRunNoticeService,
    private readonly queue: FlowRunQueueService,
    private readonly clock: ClockService,
    private readonly views: FlowRunViewService,
    private readonly turns: FlowTaskTurnService,
    private readonly toolAsks: FlowToolAskService,
  ) {}

  public async relayed({
    choice,
    ...input
  }: RelayedAnswerInput): Promise<RelayOutcome> {
    const run = await this.runs.getById(input.runId);
    const suspension =
      run === null ? null : this.views.suspensionOf(run, input.seq);
    if (suspension === null) {
      return this.toolAsks.relayed(input, choice);
    }
    const choices: readonly string[] =
      suspension.kind === "ask"
        ? suspension.buttons
        : suspension.kind === "choice"
          ? suspension.variants.flatMap(({ label, ruledOut }) =>
              ruledOut === null ? [label] : [],
            )
          : CONFIRM_CHOICES;
    if (!choices.includes(choice)) {
      return "unknown-choice";
    }
    const taken =
      suspension.kind !== "approval"
        ? await this.answered({ ...input, answer: choice, fields: {} })
        : choice === "approve"
          ? (await this.approved(input)) !== null
          : await this.rejected(input);
    return taken ? "answered" : "closed";
  }

  public async openedAgain(taskId: string): Promise<void> {
    for (const { id, taskId: owner } of await this.runs.unfinished()) {
      if (owner === taskId) {
        await this.queue.queued(id, async () => {
          const run = await this.runs.getById(id);
          if (run !== null) {
            this.notice.askOpenedAgain(run);
          }
        });
      }
    }
  }

  public notifyFailed({ runId, seq }: StepRunInput): Promise<boolean> {
    return this.queue.queued(runId, async () => {
      const run = await this.runs.getById(runId);
      if (run?.notifyFailed(seq, this.clock.now()) !== true) {
        return false;
      }
      await this.runs.save(run);
      this.notice.runChanged(run);
      return true;
    });
  }

  public answered({
    runId,
    seq,
    answer,
    fields,
    answerer,
  }: AnswerStepInput): Promise<boolean> {
    return this.queue.queued(runId, async () => {
      const run = await this.runs.getById(runId);
      if (run === null) {
        return false;
      }
      const at = this.clock.now();
      const from = run.sessionFrom() ?? null;
      const end = run.answered({
        seq,
        answer,
        fields,
        answerer,
        nextSessionId: randomUUID(),
        at,
      });
      if (end.kind === "ignored") {
        return false;
      }
      await this.turns.turnedOnFor(run);
      await this.runs.save(run);
      this.notice.askClosed(run, seq);
      if (end.kind === "next") {
        await this.scriptSteps.opened(run, { from, next: end.step, at });
      }
      this.notice.runChanged(run);
      return true;
    });
  }

  public approved({
    runId,
    seq,
    answerer,
  }: AnsweredStepInput): Promise<StepTarget | null> {
    return this.queue.queued(runId, async () => {
      const run = await this.runs.getById(runId);
      if (run === null) {
        return null;
      }
      const from = run.sessionFrom() ?? null;
      const approved = run.approved({
        seq,
        sessionId: this.scriptSteps.sessionFor(run, seq),
        answerer,
        at: this.clock.now(),
      });
      const step = run.stepAt(seq);
      if (!approved || step === null) {
        return null;
      }
      await this.turns.turnedOnFor(run);
      await this.runs.save(run);
      this.notice.askClosed(run, seq);
      await this.scriptSteps.resumed(run, { from, next: step });
      this.notice.runChanged(run);
      return run.runs().targetAt(seq);
    });
  }

  public rejected({
    runId,
    seq,
    answerer,
  }: AnsweredStepInput): Promise<boolean> {
    return this.queue.queued(runId, async () => {
      const run = await this.runs.getById(runId);
      if (run?.rejected({ seq, answerer, at: this.clock.now() }) !== true) {
        return false;
      }
      await this.turns.refuseWhileAway(run.taskId);
      await this.runs.save(run);
      this.notice.askClosed(run, seq);
      this.notice.runChanged(run);
      return true;
    });
  }
}
