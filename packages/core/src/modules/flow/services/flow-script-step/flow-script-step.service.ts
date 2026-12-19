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
import { FlowRunNoticeService } from "@repo/core/modules/flow/services/flow-run-notice/flow-run-notice.service";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import { SessionService } from "@repo/core/modules/session/session.service";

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
    private readonly notice: FlowRunNoticeService,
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
      if (run.heldFor(seq).length > 0 || run.path().stop() !== null) {
        await this.runs.save(run);
        this.notice.changed(from);
      }
      return false;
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
    const from = run.runs().sessionIds().at(-1) ?? null;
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
    if (!run.isOver()) {
      this.notice.stepStarted(run, { step: seq, at });
    }
    return { kind: "step", runId: run.id, seq };
  }

  public startAt(run: FlowRunAggregate, seq: number): StepStart {
    return this.expansion.startOf(run.snapshot, {
      index: run.path().placeOf(seq),
      seq,
      round: run.path().playAt(seq).round,
      outputs: run.runs().outputsBefore(seq),
      masked: false,
      item: run.stepAt(seq)?.item?.value ?? null,
      args: run.stepAt(seq)?.args ?? null,
      sessionBefore: run.runs().sessionBefore(seq),
    });
  }

  public sessionFor(run: FlowRunAggregate, seq: number): string | null {
    return run.path().snapshotStep(seq)?.kind === "skill" ? randomUUID() : null;
  }

  public async opened(
    run: FlowRunAggregate,
    { from, next, at }: OpenInput,
  ): Promise<void> {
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

  private changedIn(step: StepRunEntity): void {
    if (step.sessionId !== null) {
      this.notice.changed(step.sessionId);
    }
  }

  private async sessionOpened(
    run: FlowRunAggregate,
    { from, sessionId, seq }: SessionOpenInput,
  ): Promise<void> {
    const step = this.startAt(run, seq);
    if (from !== null) {
      await this.sessions.startStep(from, { sessionId, step });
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
        prompt: step.prompt,
        model: step.model,
        effort: step.effort,
        permissionMode: launch.permissionMode,
        fastMode: launch.fastMode,
      },
      step,
    );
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
