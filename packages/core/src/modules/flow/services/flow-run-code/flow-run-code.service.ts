import { Inject, Injectable } from "@nestjs/common";
import { EventsHandler, type IEventHandler } from "@nestjs/cqrs";
import {
  CheckpointService,
  type LeftPlace,
} from "@repo/core/modules/checkpoint/checkpoint.service";
import { CodeStaysException } from "@repo/core/modules/checkpoint/domain/checkpoint/checkpoint.exceptions";
import {
  FLOW_RUN_REPOSITORY,
  type FlowRunRepositoryPort,
} from "@repo/core/modules/flow/database/flow-run/flow-run.repository.port";
import type { FlowRunAggregate } from "@repo/core/modules/flow/domain/flow-run/flow-run.aggregate";
import { FlowStepStartedEvent } from "@repo/core/modules/flow/domain/flow-run/flow-step-started.event";
import {
  FLOW_FILE_EXTENSIONS,
  FLOWS_FOLDER,
} from "@repo/core/modules/flow/domain/flow/flow.catalog";
import type {
  FlowLaunch,
  FlowRef,
} from "@repo/core/modules/flow/domain/flow/flow.types";
import { AskedScriptsDomainService } from "@repo/core/modules/flow/domain/services/asked-scripts/asked-scripts.domain-service";
import { KeptVariantDomainService } from "@repo/core/modules/flow/domain/services/kept-variant/kept-variant.domain-service";
import type { AgainStart } from "@repo/core/modules/flow/domain/services/run-again/run-again.types";
import type {
  CodeLeaving,
  CodeOutlookInput,
  CodeStart,
  RunCodeView,
  VariantCarry,
} from "@repo/core/modules/flow/services/flow-run-code/flow-run-code.types";
import { FlowRunStopService } from "@repo/core/modules/flow/services/flow-run-stop/flow-run-stop.service";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import { SessionService } from "@repo/core/modules/session/session.service";
import { WorktreeService } from "@repo/core/modules/worktree/worktree.service";

interface PlayedStepPlace {
  runId: string;
  seq: number;
}

interface CodePoint {
  at: LeftPlace | null;
}

const PROJECT_SKILLS = ".claude/skills";
const PROJECT_SERVERS = ".mcp.json";

const RUN_PLAYS =
  "Another run of this task is not over: wait for its end or stop it first.";

const STEP_ENDS = "A step that was stopped is still ending: try again shortly.";

@EventsHandler(FlowStepStartedEvent)
@Injectable()
export class FlowRunCodeService implements IEventHandler<FlowStepStartedEvent> {
  private readonly logger: LoggerPort;
  private carry: VariantCarry = () => Promise.resolve();

  public constructor(
    @Inject(FLOW_RUN_REPOSITORY) private readonly runs: FlowRunRepositoryPort,
    private readonly checkpoints: CheckpointService,
    private readonly worktrees: WorktreeService,
    private readonly sessions: SessionService,
    private readonly stops: FlowRunStopService,
    private readonly scripts: AskedScriptsDomainService,
    private readonly variants: KeptVariantDomainService,
    logging: LoggingService,
  ) {
    this.logger = logging.child({ context: "flow" });
    checkpoints.tellsSavedRunsWith(
      async (runId) => (await runs.getById(runId)) !== null,
    );
  }

  public carriesVariantsWith(carry: VariantCarry): void {
    this.carry = carry;
  }

  public async handle({ props }: FlowStepStartedEvent): Promise<void> {
    if ((await this.worktrees.placeOf(props.taskId)) !== null) {
      await this.kept(props);
    }
  }

  public async kept({ runId, seq }: PlayedStepPlace): Promise<void> {
    try {
      let run = await this.runs.getById(runId);
      let at: number | null = seq;
      for (
        let parent = run?.parent() ?? null;
        parent !== null;
        parent = run?.parent() ?? null
      ) {
        at = parent.seq;
        run = await this.runs.getById(parent.runId);
      }
      let play = at;
      while (at !== null) {
        play = at;
        at = run?.stepAt(at)?.parentSeq ?? null;
      }
      const runKey = run?.key ?? null;
      if (run !== null && runKey !== null) {
        const { taskId } = run;
        await this.checkpoints.takeBefore({ taskId, runKey, seq: play });
      }
    } catch (error) {
      this.logger.warn("the code before a step was not kept", {
        runId,
        seq,
        err: error,
      });
    }
  }

  public async viewOf(
    run: FlowRunAggregate,
    { plan, number }: CodeOutlookInput,
  ): Promise<RunCodeView | null> {
    const start = plan?.start ?? null;
    const { taskId, key } = run;
    const [outlook, point, taken] = await Promise.all([
      this.checkpoints.outlook({ taskId, number }),
      start === null ? null : this.pointOf(run, start),
      key === null ? [] : this.checkpoints.ofRun({ taskId, runKey: key }),
    ]);
    if (outlook === null) {
      return null;
    }
    const seqs = new Set(taken.map(({ seq }) => seq));
    return {
      ...outlook,
      start: start === null ? "now" : this.codeStartOf(point, seqs),
      checkpoints: [...this.firstPlaysOf(run)].flatMap(([stepId, seq]) =>
        seqs.has(seq) ? [stepId] : [],
      ),
    };
  }

  public async leaves(
    run: FlowRunAggregate,
    { again, start, launch, inWorktree }: CodeLeaving,
  ): Promise<void> {
    const { taskId } = run;
    const { key: runKey } = again;
    if (runKey === null || !(await this.worktrees.ownsFolder(taskId))) {
      return;
    }
    const runs = await this.runs.ofTasks([taskId]);
    const earlier = this.keysOf(runs);
    const point = await this.pointOf(run, start);
    if (point === null) {
      await this.checkpoints.staysOn({ taskId, runKey, earlier });
    } else {
      await this.refuseWhileBusy(taskId, runs);
      await this.checkpoints.goBack({
        taskId,
        runId: again.id,
        runKey,
        number: run.nextNumberIn(runs),
        earlier,
        at: await this.keptAt(point),
        carried: inWorktree ? this.carriedBy(launch) : [],
      });
    }
    if (run.key !== null) {
      await this.checkpoints.carry({
        taskId,
        from: run.key,
        to: runKey,
        seqs: start.kept
          .filter(({ parentSeq }) => parentSeq === null)
          .map(({ seq }) => seq),
      });
    }
    const moves = this.variants.movesOf(run, again);
    if (moves.length > 0) {
      await this.carry({ taskId, moves });
    }
  }

  public async joins(taskId: string, runKey: string): Promise<void> {
    const earlier = this.keysOf(await this.runs.ofTasks([taskId]));
    if (earlier.length > 0) {
      await this.checkpoints.staysOn({ taskId, runKey, earlier });
    }
  }

  public settled(taskId: string): Promise<void> {
    return this.checkpoints.settle(taskId).catch((error: unknown) => {
      this.logger.warn("the code of a run is settled at the next start", {
        taskId,
        err: error,
      });
    });
  }

  public undone(taskId: string): Promise<void> {
    return this.checkpoints.undo(taskId);
  }

  public async recovered(): Promise<void> {
    try {
      for (const { taskId } of await this.checkpoints.cutShort()) {
        await this.checkpoints.recover(taskId).catch((error: unknown) => {
          this.logger.error("a code switch cut short waits", {
            taskId,
            err: error,
          });
        });
      }
    } catch (error) {
      this.logger.error("the code switches cut short stay as they are", {
        err: error,
      });
    }
  }

  private codeStartOf(
    point: CodePoint | null,
    seqs: ReadonlySet<number | null>,
  ): CodeStart {
    if (point === null) {
      return "stays";
    }
    const { at } = point;
    if (at === null || !seqs.has(at.seq)) {
      return "now";
    }
    return at.seq === null ? "left" : "before";
  }

  private firstPlaysOf(run: FlowRunAggregate): Map<string, number> {
    const first = new Map<string, number>();
    for (const { stepId, seq, parentSeq } of run.steps) {
      if (parentSeq === null && !first.has(stepId)) {
        first.set(stepId, seq);
      }
    }
    return first;
  }

  private async keptAt({ at }: CodePoint): Promise<LeftPlace | null> {
    if (at === null) {
      return null;
    }
    const taken = await this.checkpoints.ofRun(at);
    return taken.some(({ seq }) => seq === at.seq) ? at : null;
  }

  private async pointOf(
    run: FlowRunAggregate,
    start: AgainStart,
  ): Promise<CodePoint | null> {
    const { taskId, key: runKey } = run;
    const kept = new Set(start.kept.map(({ seq }) => seq));
    const play =
      run.steps.find(
        ({ parentSeq, seq }) => parentSeq === null && !kept.has(seq),
      ) ?? null;
    if (play !== null) {
      return {
        at: runKey === null ? null : { taskId, runKey, seq: play.seq },
      };
    }
    const runs = this.keysOf(await this.runs.ofTasks([taskId]));
    const there = await this.checkpoints.runThere({ taskId, runs });
    return runKey === null || there === null || there === runKey
      ? null
      : { at: { taskId, runKey, seq: null } };
  }

  private async refuseWhileBusy(
    taskId: string,
    runs: readonly FlowRunAggregate[],
  ): Promise<void> {
    if (runs.some((run) => !run.isOver())) {
      throw new CodeStaysException(RUN_PLAYS);
    }
    if (!(await this.stops.clearedInTime())) {
      throw new CodeStaysException(STEP_ENDS);
    }
    const busy = await this.sessions.busyIn(taskId);
    if (busy !== null) {
      throw new CodeStaysException(
        `The session “${busy.title}” is at work in this task: wait for its end or stop it first.`,
      );
    }
  }

  private carriedBy({
    flow,
    ref,
    serverScripts,
    suggestScripts,
  }: FlowLaunch): string[] {
    const subFlows = flow.steps.flatMap((step) =>
      step.kind === "flow" ? [step.flow] : [],
    );
    const skills = [flow, ...subFlows].flatMap(
      ({ skillVersions }) => skillVersions,
    );
    return [
      ...[ref, ...subFlows.map((one) => one.ref)].flatMap((one) =>
        this.filesOf(one),
      ),
      ...[
        ...this.scripts.scriptsOf(flow.steps),
        ...serverScripts,
        ...suggestScripts,
      ].flatMap(({ level, path }) => (level === "project" ? [path] : [])),
      ...skills.flatMap(({ level, skill }) =>
        level === "project" ? [`${PROJECT_SKILLS}/${skill}`] : [],
      ),
      PROJECT_SERVERS,
    ];
  }

  private filesOf({ level, name }: FlowRef): string[] {
    return level === "project"
      ? FLOW_FILE_EXTENSIONS.map(
          (extension) => `${FLOWS_FOLDER}/${name}${extension}`,
        )
      : [];
  }

  private keysOf(runs: readonly FlowRunAggregate[]): string[] {
    return runs.flatMap(({ key }) => (key === null ? [] : [key]));
  }
}
