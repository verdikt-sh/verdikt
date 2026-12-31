import { randomUUID } from "node:crypto";

import { Inject, Injectable } from "@nestjs/common";
import { ArgumentInvalidException } from "@repo/core/libs/exceptions/exception";
import { stepRefusalOf } from "@repo/core/modules/agent-provider/domain/agent/agent.exceptions";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import {
  FLOW_RUN_REPOSITORY,
  type FlowRunRepositoryPort,
} from "@repo/core/modules/flow/database/flow-run/flow-run.repository.port";
import type { FlowRunAggregate } from "@repo/core/modules/flow/domain/flow-run/flow-run.aggregate";
import type {
  ScriptEndStatus,
  StepFailInput,
} from "@repo/core/modules/flow/domain/flow-run/flow-run.types";
import type { StepRunEntity } from "@repo/core/modules/flow/domain/flow-run/step-run/step-run.entity";
import type { StepOutputs } from "@repo/core/modules/flow/domain/flow-run/step-run/step-run.types";
import type {
  StepStart,
  StepTarget,
} from "@repo/core/modules/flow/domain/flow/flow.types";
import { LANE_GONE } from "@repo/core/modules/flow/domain/flow/lane-failure.catalog";
import { runsInSession } from "@repo/core/modules/flow/domain/flow/session-step.types";
import type { WorkflowResume } from "@repo/core/modules/flow/domain/flow/workflow-step.types";
import { FlowExpansionDomainService } from "@repo/core/modules/flow/domain/services/flow-expansion/flow-expansion.domain-service";
import { ItemOverrideDomainService } from "@repo/core/modules/flow/domain/services/item-override/item-override.domain-service";
import { FlowLeftSkillService } from "@repo/core/modules/flow/services/flow-left-skill/flow-left-skill.service";
import { FlowMergeStepService } from "@repo/core/modules/flow/services/flow-merge-step/flow-merge-step.service";
import { FlowRunNoticeService } from "@repo/core/modules/flow/services/flow-run-notice/flow-run-notice.service";
import { FlowStepEnvironmentService } from "@repo/core/modules/flow/services/flow-step-environment/flow-step-environment.service";
import { FlowStepTurnOffService } from "@repo/core/modules/flow/services/flow-step-turn-off/flow-step-turn-off.service";
import { FlowWorkflowStepService } from "@repo/core/modules/flow/services/flow-workflow-step/flow-workflow-step.service";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import { SessionConversationNotFoundException } from "@repo/core/modules/session/domain/session/session.exceptions";
import { SessionService } from "@repo/core/modules/session/session.service";
import {
  type LanePlace,
  WorktreeService,
} from "@repo/core/modules/worktree/worktree.service";

export interface HandOverInput {
  run: FlowRunAggregate;
  from: string;
  seq: number;
}

export interface ScriptStepEndInput {
  runId: string;
  seq: number;
  attempt?: number | null;
  status: ScriptEndStatus;
  outputs: StepOutputs;
  failure?: string | null;
  stopped?: boolean;
}

interface SessionOpenInput {
  from: string | null;
  sessionId: string;
  seq: number;
  resume: WorkflowResume | null;
}

interface StepStartInput {
  seq: number;
  resume: WorkflowResume | null;
}

export interface OpenInput {
  from: string | null;
  next: StepRunEntity;
  at: Date;
}

const SESSION_NOT_CREATED = "The session of this step could not be created.";

const SESSION_NOT_CONTINUED =
  "The conversation of this step could not be resumed.";

const WORKFLOW_NOT_APPROVED = "The workflow of this step is not approved.";

const CONTINUE_PROMPT =
  "Verdikt stopped you in the middle of this step. Continue where you left off.";

@Injectable()
export class FlowScriptStepService {
  private readonly logger: LoggerPort;

  public constructor(
    @Inject(FLOW_RUN_REPOSITORY) private readonly runs: FlowRunRepositoryPort,
    private readonly sessions: SessionService,
    private readonly expansion: FlowExpansionDomainService,
    private readonly overrides: ItemOverrideDomainService,
    private readonly worktrees: WorktreeService,
    private readonly notice: FlowRunNoticeService,
    private readonly mergeSteps: FlowMergeStepService,
    private readonly clock: ClockService,
    private readonly workflowSteps: FlowWorkflowStepService,
    private readonly leftSkills: FlowLeftSkillService,
    private readonly environments: FlowStepEnvironmentService,
    private readonly turnOffs: FlowStepTurnOffService,
    logging: LoggingService,
  ) {
    this.logger = logging.child({ context: "flow" });
  }

  public async handedOver({ run, from, seq }: HandOverInput): Promise<boolean> {
    const at = this.clock.now();
    const next = run.advance({
      fromSeq: seq,
      nextSessionId: randomUUID(),
      at,
    });
    if (next === null) {
      if (run.isLaneAt(seq)) {
        await this.laneHandedOver(run, { from, seq });
        return true;
      }
      const variants = run.variantRequest() !== null;
      if (
        variants ||
        run.heldFor(seq).length > 0 ||
        run.path().stop() !== null
      ) {
        await this.runs.save(run);
        this.notice.changed(run, from);
        this.notice.variantRequested(run);
      }
      return variants;
    }
    await this.runs.save(run);
    await this.opened(run, { from, next, at });
    this.notice.changed(run, from);
    return true;
  }

  public async ended({
    runId,
    seq,
    attempt = null,
    status,
    outputs,
    failure = null,
    stopped = false,
  }: ScriptStepEndInput): Promise<void> {
    const run = await this.runs.getById(runId);
    if (run?.playsAttempt(seq, attempt) !== true) {
      return;
    }
    if (stopped && (await this.turnOffs.cuts(run, seq))) {
      await this.turnOffs.keepsCut(run);
      return;
    }
    const at = this.clock.now();
    const from = run.sessionFrom() ?? null;
    const end = run.scriptEnded({
      seq,
      status,
      failure,
      outputs,
      nextSessionId: randomUUID(),
      at,
    });
    if (end.kind === "ignored") {
      return;
    }
    await this.runs.save(run);
    if (end.kind === "next") {
      await this.opened(run, { from, next: end.step, at });
    }
    this.notice.runChanged(run);
  }

  public startedHead(run: FlowRunAggregate, at: Date): StepTarget {
    const seq = run.currentStep()?.seq ?? 0;
    this.notice.runChanged(run);
    if (!run.isOver() && run.variantRequest()?.kind !== "starting") {
      this.notice.stepStarted(run, { step: seq, at });
    }
    return { kind: "step", runId: run.id, seq };
  }

  public startAt(
    run: FlowRunAggregate,
    seq: number,
  ): Promise<StepStart | null> {
    return this.stepStartOf(run, { seq, resume: null });
  }

  private async stepStartOf(
    run: FlowRunAggregate,
    { seq, resume }: StepStartInput,
  ): Promise<StepStart | null> {
    const merge = this.mergeSteps.startOf(run, seq);
    if (merge !== null) {
      return merge;
    }
    const at = {
      index: run.path().placeOf(seq),
      seq,
      round: run.path().playAt(seq).round,
      outputs: run.runs().outputsBefore(seq),
      variants: run.variantsBefore(seq),
      masked: false,
      item: run.stepAt(seq)?.item?.value ?? null,
      args: run.stepAt(seq)?.args ?? null,
      sessionBefore: run.runs().sessionBefore(seq),
    };
    if (run.path().snapshotStep(seq)?.kind !== "workflow") {
      return this.expansion.startOf(run.snapshot, at);
    }
    const script = await this.workflowSteps.scriptOf({ run, seq });
    return script === null
      ? null
      : this.expansion.workflowStartOf(run.snapshot, {
          ...at,
          copy: this.sessions.workflowScriptPathOf(script.stepRunId),
          resume,
        });
  }

  public refusalAt(run: FlowRunAggregate, seq: number): string | null {
    const step = run.path().snapshotStep(seq);
    return step?.kind === "skill"
      ? this.overrides.problemOf({
          item: run.stepAt(seq)?.item?.value ?? null,
          step,
          skills: run.snapshot.skills,
        })
      : null;
  }

  public laneSessionsFor(run: FlowRunAggregate, seq: number): string[] {
    const step = run.stepAt(seq);
    const parentSeq = step?.parentSeq ?? null;
    const play = parentSeq === null ? step : run.stepAt(parentSeq);
    return (play?.items ?? []).map(() => randomUUID());
  }

  public sessionFor(run: FlowRunAggregate, seq: number): string | null {
    return runsInSession(run.path().snapshotStep(seq)) ||
      run.resolvesAt(seq) !== null
      ? randomUUID()
      : null;
  }

  public async opened(
    run: FlowRunAggregate,
    { from, next, at }: OpenInput,
  ): Promise<void> {
    if (await this.refused(run, { seq: next.seq, at })) {
      return;
    }
    try {
      await this.sessionOf(run, { from, next });
    } catch (error) {
      this.logger.error("the session of a flow step could not be created", {
        runId: run.id,
        seq: next.seq,
        err: error,
      });
      await this.startFailed(run, {
        seq: next.seq,
        reason: stepRefusalOf(error) ?? SESSION_NOT_CREATED,
        at: this.clock.now(),
      });
      return;
    }
    if (next.isIn("failed")) {
      return;
    }
    this.changedIn(run, next);
    this.notice.stepStarted(run, { step: next.seq, at });
  }

  public async turnedOff(
    run: FlowRunAggregate,
    { seq, sessionId }: { seq: number; sessionId: string },
  ): Promise<void> {
    await this.sessions.turn(sessionId, "off").catch((error: unknown) => {
      this.logger.warn("the session a flow step leaves stays on", {
        runId: run.id,
        seq,
        sessionId,
        err: error,
      });
    });
  }

  public async continued(
    run: FlowRunAggregate,
    steps: readonly StepRunEntity[],
  ): Promise<void> {
    for (const { seq, sessionId, workflowRun } of steps) {
      try {
        const start =
          workflowRun === null
            ? null
            : await this.stepStartOf(run, { seq, resume: workflowRun });
        if (sessionId !== null) {
          await this.sessions.continueStep(
            sessionId,
            start?.prompt ?? CONTINUE_PROMPT,
          );
        }
      } catch (error) {
        this.logger.error("the session of a flow step could not go on", {
          runId: run.id,
          seq,
          err: error,
        });
        const at = this.clock.now();
        if (run.stepFailed({ seq, reason: SESSION_NOT_CONTINUED, at })) {
          await this.runs.save(run);
        }
      }
    }
  }

  public async resumed(
    run: FlowRunAggregate,
    { from, next }: Omit<OpenInput, "at">,
  ): Promise<void> {
    try {
      await this.sessionOf(run, { from, next });
    } catch (error) {
      await this.suspendedAgain(run, next.seq);
      throw error;
    }
    this.changedIn(run, next);
    this.notice.scriptStarted(run, next.seq);
  }

  private async sessionOf(
    run: FlowRunAggregate,
    { from, next }: Omit<OpenInput, "at">,
  ): Promise<void> {
    const sessionId = next.sessionId;
    if (sessionId === null) {
      return;
    }
    await this.sessionOpened(run, {
      from,
      sessionId,
      seq: next.seq,
      resume: next.workflowRun,
    });
  }

  private async startFailed(
    run: FlowRunAggregate,
    failure: StepFailInput,
  ): Promise<boolean> {
    if (this.sessions.isQuitting()) {
      return true;
    }
    if (!run.startFailed(failure)) {
      return false;
    }
    await this.runs.save(run);
    this.logger.warn("a flow step did not start", {
      runId: run.id,
      seq: failure.seq,
      reason: failure.reason,
    });
    this.notice.runChanged(run);
    return true;
  }

  private async refused(
    run: FlowRunAggregate,
    { seq, at }: { seq: number; at: Date },
  ): Promise<boolean> {
    const reason = this.refusalAt(run, seq);
    return (
      reason !== null && (await this.startFailed(run, { seq, reason, at }))
    );
  }

  private async laneHandedOver(
    run: FlowRunAggregate,
    { from, seq }: Omit<HandOverInput, "run">,
  ): Promise<void> {
    await this.runs.save(run);
    if (run.stepAt(seq)?.endedAt !== null) {
      await this.turnedOff(run, { seq, sessionId: from });
    }
    this.notice.runChanged(run);
  }

  private changedIn(run: FlowRunAggregate, step: StepRunEntity): void {
    if (step.sessionId !== null) {
      this.notice.changed(run, step.sessionId);
    }
  }

  private async sessionOpened(
    run: FlowRunAggregate,
    open: SessionOpenInput,
  ): Promise<void> {
    try {
      await this.sessionStarted(run, open);
    } catch (error) {
      if (
        open.resume === null ||
        !(error instanceof SessionConversationNotFoundException)
      ) {
        throw error;
      }
      this.logger.warn(
        "a workflow step starts afresh: its conversation is gone",
        {
          runId: run.id,
          seq: open.seq,
          err: error,
        },
      );
      await this.sessionStarted(run, { ...open, resume: null });
    }
  }

  private async sessionStarted(
    run: FlowRunAggregate,
    open: SessionOpenInput,
  ): Promise<void> {
    const { from, sessionId, seq } = open;
    const lane = await this.laneAt(run, seq);
    const reason =
      lane === null && run.isLaneAt(seq)
        ? LANE_GONE
        : await this.leftSkills.leftAt(run, seq);
    if (reason !== null) {
      await this.startFailed(run, { seq, reason, at: this.clock.now() });
      return;
    }
    const start = await this.stepStartOf(run, { seq, resume: open.resume });
    if (start === null) {
      await this.startFailed(run, {
        seq,
        reason: WORKFLOW_NOT_APPROVED,
        at: this.clock.now(),
      });
      return;
    }
    const { conversation } = start;
    if (conversation.kind === "reuse" && conversation.sessionId !== from) {
      await this.turnedOff(run, { seq, sessionId: conversation.sessionId });
    }
    const step = {
      ...start,
      environment: await this.environments.of(run, { seq, lane }),
    };
    const laneId = lane?.laneId ?? null;
    if (from !== null) {
      await this.sessions.startStep(from, { sessionId, step, laneId });
      return;
    }
    const launch = run.snapshot.launch;
    if (launch === null) {
      throw new ArgumentInvalidException(
        "a step has no session to start from",
        { metadata: { runId: run.id, seq } },
      );
    }
    await this.sessions.create(
      {
        id: sessionId,
        taskId: run.taskId,
        laneId,
        prompt: step.prompt,
        model: step.model,
        effort: step.effort,
        permissionMode: launch.permissionMode,
        fastMode: launch.fastMode,
      },
      step,
    );
  }

  private async laneAt(
    run: FlowRunAggregate,
    seq: number,
  ): Promise<LanePlace | null> {
    if (!run.isLaneAt(seq)) {
      return null;
    }
    return this.worktrees.laneAt({ taskId: run.taskId, runId: run.id, seq });
  }

  private async suspendedAgain(
    run: FlowRunAggregate,
    seq: number,
  ): Promise<void> {
    if (run.approvalFailed(seq, this.clock.now())) {
      await this.runs.save(run);
    }
  }
}
