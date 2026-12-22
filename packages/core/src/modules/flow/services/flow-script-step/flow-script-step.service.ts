import { randomUUID } from "node:crypto";

import { Inject, Injectable } from "@nestjs/common";
import { ArgumentInvalidException } from "@repo/core/libs/exceptions/exception";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import {
  FLOW_RUN_REPOSITORY,
  type FlowRunRepositoryPort,
} from "@repo/core/modules/flow/database/flow-run/flow-run.repository.port";
import type { FlowRunAggregate } from "@repo/core/modules/flow/domain/flow-run/flow-run.aggregate";
import type { ScriptEndStatus } from "@repo/core/modules/flow/domain/flow-run/flow-run.types";
import type {
  StepOutputs,
  StepRunEntity,
} from "@repo/core/modules/flow/domain/flow-run/step-run/step-run.entity";
import type {
  StepStart,
  StepTarget,
} from "@repo/core/modules/flow/domain/flow/flow.types";
import { FlowExpansionDomainService } from "@repo/core/modules/flow/domain/services/flow-expansion/flow-expansion.domain-service";
import { ItemOverrideDomainService } from "@repo/core/modules/flow/domain/services/item-override/item-override.domain-service";
import { FlowMergeStepService } from "@repo/core/modules/flow/services/flow-merge-step/flow-merge-step.service";
import { FlowRunNoticeService } from "@repo/core/modules/flow/services/flow-run-notice/flow-run-notice.service";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import { SessionService } from "@repo/core/modules/session/session.service";
import {
  type LanePlace,
  WorktreeService,
} from "@repo/core/modules/worktree/worktree.service";
import { absoluteVariantDirOf } from "@repo/sdk/variant-path";

export interface HandOverInput {
  run: FlowRunAggregate;
  from: string;
  seq: number;
}

export interface ScriptStepEndInput {
  runId: string;
  seq: number;
  status: ScriptEndStatus;
  outputs: StepOutputs;
}

interface SessionOpenInput {
  from: string | null;
  sessionId: string;
  seq: number;
}

export interface OpenInput {
  from: string | null;
  next: StepRunEntity;
  at: Date;
}

interface SessionOfInput extends Omit<OpenInput, "at"> {
  undo: (seq: number) => Promise<void>;
}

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
        this.notice.changed(from);
        this.notice.variantRequested(run);
      }
      return variants;
    }
    await this.runs.save(run);
    await this.opened(run, { from, next, at });
    this.notice.changed(from);
    return true;
  }

  public async ended({
    runId,
    seq,
    status,
    outputs,
  }: ScriptStepEndInput): Promise<void> {
    const run = await this.runs.getById(runId);
    if (run === null) {
      return;
    }
    const at = this.clock.now();
    const from = run.sessionFrom() ?? null;
    const end = run.scriptEnded({
      seq,
      status,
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

  public startAt(run: FlowRunAggregate, seq: number): StepStart {
    const merge = this.mergeSteps.startOf(run, seq);
    if (merge !== null) {
      return merge;
    }
    return this.expansion.startOf(run.snapshot, {
      index: run.path().placeOf(seq),
      seq,
      round: run.path().playAt(seq).round,
      outputs: run.runs().outputsBefore(seq),
      variants: run.variantsBefore(seq),
      masked: false,
      item: run.stepAt(seq)?.item?.value ?? null,
      args: run.stepAt(seq)?.args ?? null,
      sessionBefore: run.runs().sessionBefore(seq),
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
    return run.path().snapshotStep(seq)?.kind === "skill" ? randomUUID() : null;
  }

  public async opened(
    run: FlowRunAggregate,
    { from, next, at }: OpenInput,
  ): Promise<void> {
    if (await this.refused(run, { seq: next.seq, at })) {
      return;
    }
    await this.sessionOf(run, {
      from,
      next,
      undo: (seq) => this.takenBack(run, seq),
    });
    this.changedIn(next);
    this.notice.stepStarted(run, { step: next.seq, at });
  }

  public async resumed(
    run: FlowRunAggregate,
    { from, next }: Omit<OpenInput, "at">,
  ): Promise<void> {
    await this.sessionOf(run, {
      from,
      next,
      undo: (seq) => this.suspendedAgain(run, seq),
    });
    this.changedIn(next);
    this.notice.scriptStarted(run, next.seq);
  }

  private async sessionOf(
    run: FlowRunAggregate,
    { from, next, undo }: SessionOfInput,
  ): Promise<void> {
    const sessionId = next.sessionId;
    if (sessionId === null) {
      return;
    }
    try {
      await this.sessionOpened(run, { from, sessionId, seq: next.seq });
    } catch (error) {
      await undo(next.seq).catch((removal: unknown) => {
        this.logger.error("the step of a session not created stays recorded", {
          sessionId,
          err: removal,
        });
      });
      throw error;
    }
  }

  private async refused(
    run: FlowRunAggregate,
    { seq, at }: { seq: number; at: Date },
  ): Promise<boolean> {
    const reason = this.refusalAt(run, seq);
    if (reason === null || !run.itemRefused(seq, at)) {
      return false;
    }
    await this.runs.save(run);
    this.logger.warn("an item of a flow step was refused at its start", {
      runId: run.id,
      seq,
      reason,
    });
    this.notice.runChanged(run);
    return true;
  }

  private async laneHandedOver(
    run: FlowRunAggregate,
    { from, seq }: Omit<HandOverInput, "run">,
  ): Promise<void> {
    await this.runs.save(run);
    if (run.stepAt(seq)?.endedAt !== null) {
      await this.sessions.turn(from, "off").catch((error: unknown) => {
        this.logger.warn("the session of a lane that ended stays on", {
          sessionId: from,
          err: error,
        });
      });
    }
    this.notice.runChanged(run);
  }

  private changedIn(step: StepRunEntity): void {
    if (step.sessionId !== null) {
      this.notice.changed(step.sessionId);
    }
  }

  private async sessionOpened(
    run: FlowRunAggregate,
    { from, sessionId, seq }: SessionOpenInput,
  ): Promise<void> {
    const lane = await this.laneAt(run, seq);
    const step = {
      ...this.startAt(run, seq),
      environment: await this.contractOf(run, { seq, lane }),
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

  private async contractOf(
    run: FlowRunAggregate,
    { seq, lane }: { seq: number; lane: LanePlace | null },
  ): Promise<Record<string, string>> {
    const variant = run.variantOf(seq);
    const worktree =
      variant === null
        ? null
        : (lane?.path ??
          (await this.worktrees.placeOf(run.taskId))?.path ??
          null);
    return {
      ...(run.key === null ? {} : { VERDIKT_RUN: run.key }),
      VERDIKT_STEP: run.path().snapshotStep(seq)?.id ?? "",
      VERDIKT_VARIANT: variant?.label ?? "",
      ...(variant === null || worktree === null
        ? {}
        : {
            VERDIKT_ARTIFACTS_DIR: absoluteVariantDirOf(worktree, variant),
          }),
    };
  }

  private async suspendedAgain(
    run: FlowRunAggregate,
    seq: number,
  ): Promise<void> {
    if (run.approvalFailed(seq, this.clock.now())) {
      await this.runs.save(run);
    }
  }

  private async takenBack(run: FlowRunAggregate, seq: number): Promise<void> {
    const before = run.runs().stepBefore(seq);
    const kind =
      before === null ? null : run.path().snapshotStep(before.seq)?.kind;
    const at = this.clock.now();
    if (kind === "skill" ? run.takeBack(seq, at) : run.interrupt(at)) {
      await this.runs.save(run);
    }
  }
}
