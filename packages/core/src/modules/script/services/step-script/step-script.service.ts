import { Inject, Injectable, type OnModuleInit } from "@nestjs/common";
import { EventsHandler, type IEventHandler } from "@nestjs/cqrs";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import { FlowSecretService } from "@repo/core/modules/flow-secret/flow-secret.service";
import { FlowBudgetReachedEvent } from "@repo/core/modules/flow/domain/flow-run/flow-budget-reached.event";
import { FlowScriptStepStartedEvent } from "@repo/core/modules/flow/domain/flow-run/flow-script-step-started.event";
import { LANE_GONE, FlowService } from "@repo/core/modules/flow/flow.service";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import {
  type OutputPiece,
  ProcessService,
} from "@repo/core/modules/process/process.service";
import { RepoService } from "@repo/core/modules/repo/repo.service";
import {
  STEP_SCRIPT_RUN_REPOSITORY,
  type StepScriptRunRepositoryPort,
} from "@repo/core/modules/script/database/step-script-run/step-script-run.repository.port";
import { CommandNotFoundDomainService } from "@repo/core/modules/script/domain/services/command-not-found/command-not-found.domain-service";
import { ScriptInterpreterDomainService } from "@repo/core/modules/script/domain/services/script-interpreter/script-interpreter.domain-service";
import { StepInputDomainService } from "@repo/core/modules/script/domain/services/step-input/step-input.domain-service";
import { WorktreeEnvironmentDomainService } from "@repo/core/modules/script/domain/services/worktree-environment/worktree-environment.domain-service";
import {
  type StepScriptDiff,
  type StepScriptLog,
  StepScriptRunAggregate,
} from "@repo/core/modules/script/domain/step-script-run/step-script-run.aggregate";
import {
  type StepScriptEnding,
  stepScriptEndingOf,
} from "@repo/core/modules/script/domain/step-script-run/step-script-run.types";
import { FrozenScriptGateService } from "@repo/core/modules/script/services/frozen-script-gate/frozen-script-gate.service";
import { LanePlaceService } from "@repo/core/modules/script/services/lane-place/lane-place.service";
import { LiveScriptService } from "@repo/core/modules/script/services/live-script/live-script.service";
import { ScriptProgressService } from "@repo/core/modules/script/services/script-progress/script-progress.service";
import { ScriptWatchService } from "@repo/core/modules/script/services/script-watch/script-watch.service";
import { StepContractService } from "@repo/core/modules/script/services/step-contract/step-contract.service";
import { StepPlaceService } from "@repo/core/modules/script/services/step-place/step-place.service";
import { SessionService } from "@repo/core/modules/session/session.service";
import { TaskStateChangedEvent } from "@repo/core/modules/task/domain/task/task-state-changed.event";
import { TrustService } from "@repo/core/modules/trust/trust.service";
import {
  type WorktreePlace,
  WorktreeService,
} from "@repo/core/modules/worktree/worktree.service";

type StepEvent =
  | FlowScriptStepStartedEvent
  | FlowBudgetReachedEvent
  | TaskStateChangedEvent;

type StepStart = FlowScriptStepStartedEvent["props"];

interface StepEnd {
  ending: StepScriptEnding;
  exitCode: number | null;
  signal: string | null;
  pathSeen: string | null;
  missingCommand: string | null;
  diff: StepScriptDiff | null;
  outputs: Record<string, string>;
  failure: string | null;
}

interface SpawnInput {
  step: StepStart;
  place: WorktreePlace;
  command: string;
  args: string[];
  env: Record<string, string>;
  input: string;
  outputs: Record<string, string>;
}

const SCRIPT_NOT_RUN = "The script of this step could not run.";

const NOT_RUN = {
  exitCode: null,
  signal: null,
  pathSeen: null,
  missingCommand: null,
  diff: null,
  outputs: {},
  failure: null,
} as const;

@EventsHandler(
  FlowScriptStepStartedEvent,
  FlowBudgetReachedEvent,
  TaskStateChangedEvent,
)
@Injectable()
export class StepScriptService
  implements IEventHandler<StepEvent>, OnModuleInit
{
  private readonly live = new Map<string, string>();
  private readonly budgeted = new Set<string>();
  private readonly logger: LoggerPort;

  public constructor(
    @Inject(STEP_SCRIPT_RUN_REPOSITORY)
    private readonly runs: StepScriptRunRepositoryPort,
    private readonly gate: FrozenScriptGateService,
    private readonly flows: FlowService,
    private readonly worktrees: WorktreeService,
    private readonly repos: RepoService,
    private readonly lanes: LanePlaceService,
    private readonly trust: TrustService,
    private readonly processes: ProcessService,
    private readonly sessions: SessionService,
    private readonly interpreters: ScriptInterpreterDomainService,
    private readonly stepInputs: StepInputDomainService,
    private readonly notFound: CommandNotFoundDomainService,
    private readonly environments: WorktreeEnvironmentDomainService,
    private readonly watch: ScriptWatchService,
    private readonly progress: ScriptProgressService,
    private readonly running: LiveScriptService,
    private readonly places: StepPlaceService,
    private readonly clock: ClockService,
    private readonly secrets: FlowSecretService,
    private readonly contracts: StepContractService,
    logging: LoggingService,
  ) {
    this.logger = logging.child({ context: "script" });
  }

  public async onModuleInit(): Promise<void> {
    this.flows.stopsScriptsWith(async ({ runId, taskId, laneSeqs: seqs }) => {
      const gone = await Promise.all([
        this.stop(this.keysOf(taskId).filter((key) => key.startsWith(runId))),
        this.lanes.close({ runId, taskId, seqs }),
      ]);
      return gone.every(Boolean);
    });
    try {
      const left = await this.runs.findRunning();
      for (const run of left) {
        this.interrupted(run, { log: run.log, at: run.updatedAt });
      }
      await this.runs.save(left);
    } catch (error) {
      this.logger.error(
        "the step scripts a stopped host left running could not be marked",
        { err: error },
      );
    }
  }

  public async handle(event: StepEvent): Promise<void> {
    if (event instanceof TaskStateChangedEvent) {
      this.places.turned(event);
      if (event.state === "off") {
        await this.stop(this.keysOf(event.taskId));
      }
      return;
    }
    if (event instanceof FlowBudgetReachedEvent) {
      const { runId, taskId, seq } = event.props;
      const keys = this.keysOf(taskId).filter((key) =>
        key.startsWith(`${runId}/${String(seq)}/`),
      );
      for (const key of keys) {
        this.budgeted.add(key);
      }
      await this.stop(keys);
      return;
    }
    await this.started(event.props);
  }

  private interrupted(
    run: StepScriptRunAggregate,
    { log, at }: { log: StepScriptLog; at: Date },
  ): void {
    run.end({
      ending: "interrupted",
      exitCode: null,
      signal: null,
      pathSeen: null,
      missingCommand: null,
      diff: null,
      log,
      at,
    });
  }

  private keysOf(taskId: string): string[] {
    return [...this.live].flatMap(([key, owner]) =>
      owner === taskId ? [key] : [],
    );
  }

  private async stop(keys: readonly string[]): Promise<boolean> {
    const gone = await Promise.all(
      keys.map(async (id) => {
        this.places.leave(id);
        const ended = this.watch.stop(id);
        const reaped = await this.processes.reapOwner({
          kind: "flow-step",
          id,
        });
        await ended;
        return !reaped.includes("unconfirmed");
      }),
    );
    return gone.every(Boolean);
  }

  private async started(step: StepStart): Promise<void> {
    const run = StepScriptRunAggregate.open({
      runId: step.runId,
      seq: step.seq,
      attempt: step.attempt,
      script: step.script.path,
      at: this.clock.now(),
    });
    if (!this.watch.begin(run.id)) {
      return;
    }
    this.live.set(run.id, step.taskId);
    try {
      await this.runs.save(run);
      this.progress.keep(run.id, {
        progressed: async (log) => {
          run.progresses({ log, at: this.clock.now() });
          await this.runs.save(run);
        },
        stillRuns: () => this.runs.stillRuns(run.id, this.clock.now()),
        interrupted: async (log) => {
          this.interrupted(run, { log, at: this.clock.now() });
          await this.runs.save(run);
        },
      });
      const end = await this.ran(run, step);
      await this.ended({ run, step }, end);
    } catch (error) {
      if (this.watch.stopped(run.id)) {
        await this.ended({ run, step }, { ending: "stopped", ...NOT_RUN });
        return;
      }
      this.logger.error("a step script could not run", {
        runId: step.runId,
        seq: step.seq,
        err: error,
      });
      await this.ended(
        { run, step },
        {
          ending: "code",
          ...NOT_RUN,
          failure: SCRIPT_NOT_RUN,
        },
      );
    }
  }

  private async ran(
    run: StepScriptRunAggregate,
    step: StepStart,
  ): Promise<StepEnd> {
    const after = await this.places.placeAfterLaunch(run.id, step.taskId);
    if (after.kind === "worktree-failed") {
      return { ending: "worktree-failed", ...NOT_RUN };
    }
    if (after.kind === "off") {
      const stopped = this.watch.stopped(run.id);
      return { ending: stopped ? "stopped" : after.ending, ...NOT_RUN };
    }
    const place = await this.lanes.placeFor(step, after.place);
    if (place === null) {
      return { ending: "code", ...NOT_RUN, failure: LANE_GONE };
    }
    const refused = await this.refused(step, place);
    if (refused !== null) {
      return refused;
    }
    if (this.watch.stopped(run.id)) {
      return { ending: "stopped", ...NOT_RUN };
    }
    return this.launched(run, { step, place });
  }

  private async refused(
    { script }: StepStart,
    place: WorktreePlace,
  ): Promise<StepEnd | null> {
    const verdict = await this.gate.verdictIn({ script, place: place.path });
    if (verdict.kind === "changed") {
      return {
        ending: "changed",
        ...NOT_RUN,
        failure: verdict.failure,
        diff: this.trust.diffBetween(script.content, verdict.content ?? ""),
      };
    }
    return verdict.kind === "untrusted"
      ? { ending: "untrusted", ...NOT_RUN }
      : null;
  }

  private async launched(
    run: StepScriptRunAggregate,
    { step, place }: { step: StepStart; place: WorktreePlace },
  ): Promise<StepEnd> {
    const { script } = step;
    const secret = await this.secrets.environmentFor({
      flow: step.flow,
      names: step.secrets,
    });
    if (secret.missing.length > 0) {
      const line = this.stepInputs.secretsLine(secret, "step");
      this.watch.run(run.id);
      this.watch.take(run.id, {
        stream: "err",
        bytes: new TextEncoder().encode(line),
      });
      return { ending: "code", ...NOT_RUN, failure: line.trimEnd() };
    }
    return this.gate.fromCopy(script, async (path) => {
      const { command, args } = this.interpreters.interpreterOf({
        content: script.content,
        path,
      });
      return this.spawnedWith(run, {
        step,
        place,
        command,
        args,
        secret: secret.env,
      });
    });
  }

  private async spawnedWith(
    run: StepScriptRunAggregate,
    {
      step,
      place,
      command,
      args,
      secret,
    }: {
      step: StepStart;
      place: WorktreePlace;
      command: string;
      args: string[];
      secret: Record<string, string>;
    },
  ): Promise<StepEnd> {
    const { script } = step;
    const [range, repo, views] = await Promise.all([
      this.lanes.rangeFor(step),
      place.repoId === null ? null : this.repos.get(place.repoId),
      this.worktrees.forTasks([step.taskId]),
    ]);
    const outputs: Record<string, string> = {};
    const channel = await this.sessions.commandChannel({
      declared: step.declared,
      onAnswer: null,
      onOutput: ({ key, value }) => {
        outputs[key] = this.secrets.maskText(value);
      },
    });
    try {
      return await this.spawned(run, {
        step,
        place,
        command,
        args,
        env: {
          ...this.environments.environmentOf(range),
          ...secret,
          ...channel.env,
          VERDIKT_INPUT_ARGUMENTS: step.argument,
          VERDIKT_FLOW_DIR: this.gate.folderOf({ script, place: place.path }),
          VERDIKT_STEP_RUN_ID: `${step.runId}/${String(step.seq)}/${String(step.round)}`,
          ...this.contracts.environmentOf(step, place),
        },
        input: JSON.stringify({
          inputs: this.stepInputs.inputsOf(step),
          steps: step.steps,
          task: {
            id: step.taskId,
            branch: views.get(step.taskId)?.branch ?? null,
            worktree: place.path,
            repo: repo?.name ?? null,
          },
          ...(step.item === null ? {} : { item: step.item }),
        }),
        outputs,
      });
    } finally {
      channel.close();
    }
  }

  private async spawned(
    run: StepScriptRunAggregate,
    { step, place, command, args, env, input, outputs }: SpawnInput,
  ): Promise<StepEnd> {
    this.watch.run(run.id);
    const started = await this.processes.start({
      owner: { kind: "flow-step", id: run.id },
      command,
      args,
      cwd: place.path,
      env,
      afterExit: "reap",
      timeoutMs: step.timeoutMs,
      input,
      onOutput: (piece: OutputPiece) => {
        this.watch.take(run.id, piece);
      },
    });
    this.running.started({
      id: run.id,
      taskId: step.taskId,
      script: step.script.path,
    });
    if (this.watch.stopped(run.id)) {
      await this.processes.reap(started.id);
    }
    const exit = await started.exited.finally(() => {
      this.running.ended(run.id);
    });
    return {
      ending: stepScriptEndingOf({
        stopped: this.watch.stopped(run.id),
        timedOut: started.timedOut(),
        signal: exit.signal,
      }),
      exitCode: exit.code,
      signal: exit.signal,
      pathSeen: this.notFound.pathToShow({
        exitCode: exit.code,
        path: started.environment.PATH ?? null,
      }),
      missingCommand: this.notFound.missingCommand({
        exitCode: exit.code,
        lines: this.watch.lines(run.id, 0)?.lines ?? [],
      }),
      diff: null,
      outputs,
      failure: null,
    };
  }

  private async ended(
    { run, step }: { run: StepScriptRunAggregate; step: StepStart },
    { outputs, failure, ...end }: StepEnd,
  ): Promise<void> {
    const { runId, seq } = run;
    if (this.progress.isQuitting()) {
      this.watch.end(run.id);
      return;
    }
    try {
      await this.progress.forget(run.id);
      if (run.status === "running") {
        run.end({
          ...end,
          ending: this.budgeted.delete(run.id)
            ? "budget"
            : this.places.endingFor(step.taskId, end.ending),
          log: this.watch.close(run.id),
          at: this.clock.now(),
        });
        await this.runs.save(run);
      }
    } catch (error) {
      this.logger.error("the end of a step script could not be kept", {
        runId,
        seq,
        err: error,
      });
    } finally {
      this.watch.end(run.id);
      this.live.delete(run.id);
      this.budgeted.delete(run.id);
    }
    await this.flows
      .scriptStepEnded({
        runId,
        seq,
        status: failure === null ? run.result() : "error",
        outputs,
        ...(run.wasCutShort() ? { stopped: true } : {}),
        ...(failure === null ? {} : { failure }),
      })
      .catch((error: unknown) =>
        this.flows.stepFailed({
          runId,
          seq,
          reason: "The end of this step's script could not be handled.",
          err: error,
        }),
      );
  }
}
