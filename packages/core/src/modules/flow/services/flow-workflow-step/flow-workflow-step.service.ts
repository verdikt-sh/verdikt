import { Inject, Injectable } from "@nestjs/common";
import { EventsHandler, type IEventHandler } from "@nestjs/cqrs";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import {
  FLOW_RUN_REPOSITORY,
  type FlowRunRepositoryPort,
} from "@repo/core/modules/flow/database/flow-run/flow-run.repository.port";
import type { FlowRunAggregate } from "@repo/core/modules/flow/domain/flow-run/flow-run.aggregate";
import { StepRunEntity } from "@repo/core/modules/flow/domain/flow-run/step-run/step-run.entity";
import { WORKFLOW_OUTPUT } from "@repo/core/modules/flow/domain/flow/workflow-step.types";
import { WorkflowStepDomainService } from "@repo/core/modules/flow/domain/services/workflow-step/workflow-step.domain-service";
import { FlowRunQueueService } from "@repo/core/modules/flow/services/flow-run-queue/flow-run-queue.service";
import type { ScriptStepEndInput } from "@repo/core/modules/flow/services/flow-script-step/flow-script-step.service";
import { FlowStepFailureService } from "@repo/core/modules/flow/services/flow-step-failure/flow-step-failure.service";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import { WorkflowRunStartedEvent } from "@repo/core/modules/session/domain/session/workflow-run-started.event";
import {
  SessionService,
  type SessionToolGrant,
} from "@repo/core/modules/session/session.service";
import { TrustService } from "@repo/core/modules/trust/trust.service";

export interface WorkflowStepAt {
  run: FlowRunAggregate;
  seq: number;
}

export interface WorkflowReplyEnd extends WorkflowStepAt {
  sessionId: string;
  marker: boolean;
  waited: boolean;
}

export type WorkflowReplyOutcome =
  | { kind: "running" }
  | { kind: "late" }
  | { kind: "over"; end: ScriptStepEndInput };

@Injectable()
@EventsHandler(WorkflowRunStartedEvent)
export class FlowWorkflowStepService implements IEventHandler<WorkflowRunStartedEvent> {
  private readonly logger: LoggerPort;

  public constructor(
    @Inject(FLOW_RUN_REPOSITORY) private readonly runs: FlowRunRepositoryPort,
    private readonly sessions: SessionService,
    private readonly trust: TrustService,
    private readonly workflowSteps: WorkflowStepDomainService,
    private readonly queue: FlowRunQueueService,
    private readonly failures: FlowStepFailureService,
    private readonly clock: ClockService,
    logging: LoggingService,
  ) {
    this.logger = logging.child({ context: "flow-workflow-step" });
  }

  public async handle({
    sessionId,
    runId,
  }: WorkflowRunStartedEvent): Promise<void> {
    try {
      const found = await this.runs.bySessionId(sessionId);
      if (found !== null) {
        await this.queue.queued(found.id, () => this.kept(sessionId, runId));
      }
    } catch (error) {
      await this.failures.failedIn({
        sessionId,
        reason: "The workflow run this step started could not be followed.",
        err: error,
      });
    }
  }

  private async kept(sessionId: string, workflowRunId: string): Promise<void> {
    const run = await this.runs.bySessionId(sessionId);
    const seq = run?.runs().stepOf(sessionId)?.seq ?? null;
    if (
      run !== null &&
      seq !== null &&
      run.workflowRunStarted({
        seq,
        runId: workflowRunId,
        at: this.clock.now(),
      })
    ) {
      await this.runs.save(run);
    }
  }

  public async scriptOf({
    run,
    seq,
  }: WorkflowStepAt): Promise<SessionToolGrant["workflowScript"]> {
    const step = run.path().snapshotStep(seq);
    if (step?.kind !== "workflow") {
      return null;
    }
    const { script } = step;
    const verdict = await this.trust.frozenVerdict({
      script,
      content: script.content,
    });
    if (verdict.kind !== "open") {
      this.logger.warn("a workflow step runs a workflow not approved", {
        runId: run.id,
        seq,
        workflow: step.workflow,
        verdict: verdict.kind,
      });
      return null;
    }
    return {
      stepRunId: StepRunEntity.idOf(run.id, seq),
      bytes: script.content,
    };
  }

  public async ended({
    run,
    seq,
    sessionId,
    marker,
    waited,
  }: WorkflowReplyEnd): Promise<WorkflowReplyOutcome> {
    const step = run.path().snapshotStep(seq);
    if (step?.kind !== "workflow") {
      return { kind: "running" };
    }
    const end = await this.sessions.workflowEndOf({
      sessionId,
      runId: run.stepAt(seq)?.workflowRunId ?? null,
      stepRunId: StepRunEntity.idOf(run.id, seq),
    });
    const outcome = this.workflowSteps.outputOf({
      workflow: step.workflow,
      end,
      finished: marker,
    });
    if (outcome.kind === "running") {
      this.logger.info("a workflow step waits for its workflow to end", {
        runId: run.id,
        seq,
        end: end.kind,
      });
      return { kind: "running" };
    }
    if (outcome.kind === "late" && !waited) {
      this.logger.info(
        "a workflow step waits for the summary of its workflow",
        { runId: run.id, seq, reason: outcome.reason },
      );
      return { kind: "late" };
    }
    const refusal =
      outcome.kind === "result"
        ? this.sessions.outputRefusal({
            key: WORKFLOW_OUTPUT,
            value: outcome.value,
          })
        : outcome.reason;
    if (outcome.kind !== "result" || refusal !== null) {
      this.logger.warn("a workflow step failed", {
        runId: run.id,
        seq,
        reason: refusal,
      });
      return {
        kind: "over",
        end: {
          runId: run.id,
          seq,
          status: "failed",
          outputs: {},
          failure: refusal,
        },
      };
    }
    return {
      kind: "over",
      end: {
        runId: run.id,
        seq,
        status: "success",
        outputs: { [WORKFLOW_OUTPUT]: outcome.value },
      },
    };
  }
}
