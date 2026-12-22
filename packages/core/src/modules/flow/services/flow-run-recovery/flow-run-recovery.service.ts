import { Inject, Injectable } from "@nestjs/common";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import {
  FLOW_RUN_REPOSITORY,
  type FlowRunRepositoryPort,
} from "@repo/core/modules/flow/database/flow-run/flow-run.repository.port";
import type { FlowRunAggregate } from "@repo/core/modules/flow/domain/flow-run/flow-run.aggregate";
import { runsInSession } from "@repo/core/modules/flow/domain/flow/session-step.types";
import { SubFlowService } from "@repo/core/modules/flow/services/sub-flow/sub-flow.service";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import { SessionService } from "@repo/core/modules/session/session.service";

@Injectable()
export class FlowRunRecoveryService {
  private readonly logger: LoggerPort;

  public constructor(
    @Inject(FLOW_RUN_REPOSITORY) private readonly runs: FlowRunRepositoryPort,
    private readonly sessions: SessionService,
    private readonly clock: ClockService,
    private readonly subFlows: SubFlowService,
    logging: LoggingService,
  ) {
    this.logger = logging.child({ context: "flow" });
  }

  public async unfinished(): Promise<string[]> {
    try {
      return (await this.runs.unfinished()).map(({ id }) => id);
    } catch (error) {
      this.logger.error("the unfinished runs stay as the app left them", {
        err: error,
      });
      return [];
    }
  }

  public async recovered(runId: string): Promise<string[]> {
    const run = await this.stored(runId);
    if (run === null || (await this.stoppedWithParent(run))) {
      return [];
    }
    if (run.variantRequest() !== null) {
      return [];
    }
    try {
      await this.repaired(run);
    } catch (error) {
      this.logger.error(
        "the steps handed over to no session stay handed over",
        { runId: run.id, err: error },
      );
    }
    try {
      await this.subFlows.resumedOnFlowStep(run);
    } catch (error) {
      this.logger.error("a run waiting on its sub-flow stays waiting", {
        runId: run.id,
        err: error,
      });
    }
    try {
      return await this.interrupted(run);
    } catch (error) {
      this.logger.error("the runs whose claude is gone stay running", {
        runId: run.id,
        err: error,
      });
      return [];
    }
  }

  private async stoppedWithParent(run: FlowRunAggregate): Promise<boolean> {
    try {
      return await this.subFlows.stoppedWithParent(run);
    } catch (error) {
      this.logger.error("the sub-flow of a stopped run could not be stopped", {
        runId: run.id,
        err: error,
      });
      return false;
    }
  }

  private async stored(runId: string): Promise<FlowRunAggregate | null> {
    try {
      return await this.runs.getById(runId);
    } catch (error) {
      this.logger.error("an unfinished run stays as the app left it", {
        runId,
        err: error,
      });
      return null;
    }
  }

  private async repaired(run: FlowRunAggregate): Promise<void> {
    const current = run.currentStep();
    if (
      current !== null &&
      current.seq > 0 &&
      runsInSession(run.path().snapshotStep(current.seq)) &&
      (current.sessionId === null ||
        (await this.sessions.titleOf(current.sessionId)) === null)
    ) {
      if (run.takeBack(current.seq, this.clock.now())) {
        await this.runs.save(run);
      }
    }
  }

  private async interrupted(run: FlowRunAggregate): Promise<string[]> {
    const current = run.currentStep();
    const sessionId = current?.sessionId ?? null;
    const orphan =
      current !== null &&
      run.path().snapshotStep(current.seq)?.kind === "script";
    if (
      (sessionId === null && !orphan) ||
      run.status !== "running" ||
      (sessionId !== null && this.sessions.isLive(sessionId)) ||
      !run.interrupt(this.clock.now())
    ) {
      return [];
    }
    await this.runs.save(run);
    return sessionId === null ? run.runs().sessionIds() : [sessionId];
  }
}
