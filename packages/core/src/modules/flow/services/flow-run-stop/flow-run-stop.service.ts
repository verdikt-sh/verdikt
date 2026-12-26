import {
  type BeforeApplicationShutdown,
  Inject,
  Injectable,
} from "@nestjs/common";
import { InFlight } from "@repo/core/libs/async/in-flight";
import {
  FLOW_RUN_REPOSITORY,
  type FlowRunRepositoryPort,
} from "@repo/core/modules/flow/database/flow-run/flow-run.repository.port";
import type { FlowRunAggregate } from "@repo/core/modules/flow/domain/flow-run/flow-run.aggregate";
import { FlowRunNoticeService } from "@repo/core/modules/flow/services/flow-run-notice/flow-run-notice.service";
import {
  FLOW_STOP_TIMINGS,
  type FlowStopTimings,
} from "@repo/core/modules/flow/services/flow-run-stop/flow-run-stop.config";
import type { StepRunInput } from "@repo/core/modules/flow/services/flow-step-output/flow-step-output.service";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import { SessionService } from "@repo/core/modules/session/session.service";

export interface StoppedRun {
  runId: string;
  taskId: string;
  laneSeqs: readonly number[];
}

export type ScriptStop = (run: StoppedRun) => Promise<boolean>;

export interface CanceledRun {
  run: FlowRunAggregate;
  sessionIds: readonly string[];
}

export interface LaneSteps {
  runId: string;
  seqs: readonly number[];
}

@Injectable()
export class FlowRunStopService implements BeforeApplicationShutdown {
  readonly #clearing = new InFlight();
  private readonly logger: LoggerPort;
  private stopScripts: ScriptStop = () => Promise.resolve(true);

  public constructor(
    @Inject(FLOW_RUN_REPOSITORY) private readonly runs: FlowRunRepositoryPort,
    private readonly sessions: SessionService,
    private readonly notice: FlowRunNoticeService,
    @Inject(FLOW_STOP_TIMINGS) private readonly timings: FlowStopTimings,
    logging: LoggingService,
  ) {
    this.logger = logging.child({ context: "flow" });
  }

  public async beforeApplicationShutdown(): Promise<void> {
    await this.endsWithin(
      this.#clearing.settled(),
      this.timings.shutdownWaitMs,
    );
  }

  public stopsScriptsWith(stop: ScriptStop): void {
    this.stopScripts = stop;
  }

  public cleared(canceled: CanceledRun): Promise<void> {
    return this.#clearing.track(() => this.clear(canceled));
  }

  public clearedInTime(): Promise<boolean> {
    return this.endsWithin(
      this.#clearing.settled(),
      this.timings.archiveWaitMs,
    );
  }

  public async neverCreated(
    runId: string,
    sessionIds: readonly string[],
  ): Promise<string[]> {
    try {
      const titles = await Promise.all(
        sessionIds.map((sessionId) => this.sessions.titleOf(sessionId)),
      );
      return sessionIds.filter((_, index) => titles[index] === null);
    } catch (error) {
      this.logger.warn("the sessions of a stopped run could not be looked up", {
        runId,
        err: error,
      });
      return [];
    }
  }

  public async laneSessionsEnded({ runId, seqs }: LaneSteps): Promise<void> {
    const run = await this.runs.getById(runId);
    if (run === null) {
      return;
    }
    await Promise.all(
      seqs.map(async (seq) => {
        const sessionId = run.stepAt(seq)?.sessionId ?? null;
        if (run.isLaneAt(seq) && sessionId !== null) {
          await this.sessionGone(run.id, sessionId);
        }
      }),
    );
  }

  public leftSessionsEnded(choice: StepRunInput): Promise<void> {
    return this.#clearing.track(async () => {
      const { runId, seq } = choice;
      try {
        await Promise.all(
          (await this.leftSessionsOf(choice)).map((sessionId) =>
            this.sessionGone(runId, sessionId),
          ),
        );
      } catch (error) {
        this.logger.error(
          "the sessions of the variants not kept could not be turned off",
          { runId, seq, err: error },
        );
      }
    });
  }

  public async waitedByArchive(
    taskId: string,
    work: Promise<unknown>,
  ): Promise<void> {
    if (!(await this.endsWithin(work, this.timings.archiveWaitMs))) {
      this.logger.warn(
        "the archive of a task goes on before its flow runs are cleared",
        { taskId },
      );
    }
  }

  private async leftSessionsOf({
    runId,
    seq,
  }: StepRunInput): Promise<string[]> {
    const run = await this.runs.getById(runId);
    if (run === null) {
      return [];
    }
    const left = run.variantsLeftAt(seq);
    const sessionIds = left.flatMap((step) => step.sessionIds());
    let above = (await this.runs.childrenOf([runId])).filter((child) =>
      left.some((step) => step.seq === child.parent()?.seq),
    );
    while (above.length > 0) {
      sessionIds.push(...above.flatMap((child) => child.runs().sessionIds()));
      above = await this.runs.childrenOf(above.map((child) => child.id));
    }
    return sessionIds;
  }

  private async clear({ run, sessionIds }: CanceledRun): Promise<void> {
    const gone = await Promise.all([
      this.scriptsGone(run),
      ...sessionIds.map((sessionId) => this.sessionGone(run.id, sessionId)),
    ]);
    if (gone.every(Boolean)) {
      this.notice.lanesClosing(run);
      return;
    }
    this.logger.warn(
      "the lane worktrees of a stopped run stay, since a process may still run",
      { runId: run.id },
    );
  }

  private async scriptsGone(run: FlowRunAggregate): Promise<boolean> {
    try {
      return await this.stopScripts({
        runId: run.id,
        taskId: run.taskId,
        laneSeqs: run.closingLanes(),
      });
    } catch (error) {
      this.logger.error("the scripts of a stopped run could not be stopped", {
        runId: run.id,
        err: error,
      });
      return false;
    }
  }

  private async sessionGone(
    runId: string,
    sessionId: string,
  ): Promise<boolean> {
    try {
      return (await this.sessions.turn(sessionId, "off")).gone;
    } catch (error) {
      this.logger.error("a session of a stopped run could not be turned off", {
        runId,
        sessionId,
        err: error,
      });
      return !this.sessions.isLive(sessionId);
    }
  }

  private async endsWithin(
    work: Promise<unknown>,
    waitMs: number,
  ): Promise<boolean> {
    const late = Promise.withResolvers<boolean>();
    const timer = setTimeout(() => {
      late.resolve(false);
    }, waitMs);
    try {
      return await Promise.race([work.then(() => true), late.promise]);
    } finally {
      clearTimeout(timer);
    }
  }
}
