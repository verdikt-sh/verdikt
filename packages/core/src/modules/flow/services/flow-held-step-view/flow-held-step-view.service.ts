import { Injectable } from "@nestjs/common";
import type { FlowRunAggregate } from "@repo/core/modules/flow/domain/flow-run/flow-run.aggregate";
import type { StepRunEntity } from "@repo/core/modules/flow/domain/flow-run/step-run/step-run.entity";
import type { EarlierAttempt } from "@repo/core/modules/flow/domain/flow-run/step-run/step-run.types";
import { FlowReferenceDomainService } from "@repo/core/modules/flow/domain/services/flow-reference/flow-reference.domain-service";
import { FlowResolutionDomainService } from "@repo/core/modules/flow/domain/services/flow-resolution/flow-resolution.domain-service";
import { StepAgentDomainService } from "@repo/core/modules/flow/domain/services/step-agent/step-agent.domain-service";
import { FlowRunRowService } from "@repo/core/modules/flow/services/flow-run-row/flow-run-row.service";
import type {
  FlowRunView,
  StepAttemptView,
  StepRunView,
} from "@repo/core/modules/flow/services/flow-run-view/flow-run-view.types";
import { SessionService } from "@repo/core/modules/session/session.service";

@Injectable()
export class FlowHeldStepViewService {
  public constructor(
    private readonly resolution: FlowResolutionDomainService,
    private readonly agents: StepAgentDomainService,
    private readonly rows: FlowRunRowService,
    private readonly sessions: SessionService,
    private readonly references: FlowReferenceDomainService,
  ) {}

  public viewOf(
    run: FlowRunAggregate,
    seq: number,
  ): Pick<FlowRunView, "continues" | "skipTo" | "reruns"> {
    return {
      continues: this.isContinuable(run, seq),
      reruns: run
        .rerunVariantsAt(seq)
        .map(({ item }) => this.references.labelOf(item?.value ?? "")),
      skipTo:
        run.skipTargetsAt(seq)?.map(({ to, answers }) => {
          const index = run.snapshot.steps.findIndex(({ id }) => id === to);
          const step = run.snapshot.steps[index] ?? null;
          return {
            to,
            does: step === null ? null : this.resolution.doesOf(step),
            stepIndex: step === null ? null : index,
            answers,
          };
        }) ?? null,
    };
  }

  public async continues(run: FlowRunAggregate, seq: number): Promise<boolean> {
    if (!this.isContinuable(run, seq)) {
      return false;
    }
    for (const { sessionId } of run.interruptedSessionsAt(seq)) {
      if (sessionId === null || !(await this.sessions.canContinue(sessionId))) {
        return false;
      }
    }
    return true;
  }

  private isContinuable(run: FlowRunAggregate, seq: number): boolean {
    const steps = run.interruptedSessionsAt(seq);
    return (
      steps.length > 0 &&
      steps.every((step) => {
        const agent = this.rows.agentOf(
          run.path().snapshotStep(step.seq),
          step.item?.value ?? null,
        );
        return agent !== null && this.agents.has(agent, "resume");
      })
    );
  }

  public playedOf(
    step: StepRunEntity,
  ): Pick<StepRunView, "startedAt" | "endedAt" | "attempts"> {
    return {
      startedAt: step.lastStartedAt.toISOString(),
      endedAt: step.endedAt?.toISOString() ?? null,
      attempts: this.attemptsOf(step),
    };
  }

  private attemptsOf(played: StepRunEntity): StepAttemptView[] {
    const current: EarlierAttempt = {
      attempt: played.attempt,
      sessionId: played.sessionId,
      status: played.status,
      failure: played.failure,
      exit: played.exit,
      startedAt: played.lastStartedAt,
      endedAt: played.endedAt,
    };
    return [...played.earlier, current].map((one) => ({
      attempt: one.attempt,
      sessionId: one.sessionId,
      status: one.status,
      failure: one.failure,
      exitCode: one.exit?.code ?? null,
      signal: one.exit?.signal ?? null,
      startedAt: one.startedAt.toISOString(),
      endedAt: one.endedAt?.toISOString() ?? null,
    }));
  }
}
