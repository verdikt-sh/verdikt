import { Inject, Injectable, type OnModuleInit } from "@nestjs/common";
import { EventsHandler, type IEventHandler } from "@nestjs/cqrs";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import { FlowSecretService } from "@repo/core/modules/flow-secret/flow-secret.service";
import { FlowBudgetReachedEvent } from "@repo/core/modules/flow/domain/flow-run/flow-budget-reached.event";
import { FlowRunStoppedEvent } from "@repo/core/modules/flow/domain/flow-run/flow-run-stopped.event";
import { FlowScriptStepStartedEvent } from "@repo/core/modules/flow/domain/flow-run/flow-script-step-started.event";
import { FlowService } from "@repo/core/modules/flow/flow.service";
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
  StepScriptRunAggregate,
} from "@repo/core/modules/script/domain/step-script-run/step-script-run.aggregate";
import type { StepScriptEnding } from "@repo/core/modules/script/domain/step-script-run/step-script-run.types";
import { FrozenScriptGateService } from "@repo/core/modules/script/services/frozen-script-gate/frozen-script-gate.service";
import { LanePlaceService } from "@repo/core/modules/script/services/lane-place/lane-place.service";
import { LaunchWaitService } from "@repo/core/modules/script/services/launch-wait/launch-wait.service";
import { ScriptWatchService } from "@repo/core/modules/script/services/script-watch/script-watch.service";
import { SessionService } from "@repo/core/modules/session/session.service";
import { TaskStateChangedEvent } from "@repo/core/modules/task/domain/task/task-state-changed.event";
import { TaskService } from "@repo/core/modules/task/task.service";
import { TrustService } from "@repo/core/modules/trust/trust.service";
import { VariantService } from "@repo/core/modules/variant/variant.service";
import {
  type WorktreePlace,
  WorktreeService,
} from "@repo/core/modules/worktree/worktree.service";

type StepEvent =
  | FlowScriptStepStartedEvent
  | FlowRunStoppedEvent
  | FlowBudgetReachedEvent
  | TaskStateChangedEvent;

type StepPlace =
  | { kind: "ready"; place: WorktreePlace }
  | { kind: "off" }
  | { kind: "worktree-failed" };

type StepStart = FlowScriptStepStartedEvent["props"];

interface StepEnd {
  ending: StepScriptEnding;
  exitCode: number | null;
  signal: string | null;
  pathSeen: string | null;
  missingCommand: string | null;
  diff: StepScriptDiff | null;
  outputs: Record<string, string>;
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

const NOT_RUN = {
  exitCode: null,
  signal: null,
  pathSeen: null,
  missingCommand: null,
  diff: null,
  outputs: {},
} as const;

@EventsHandler(
  FlowScriptStepStartedEvent,
  FlowRunStoppedEvent,
  FlowBudgetReachedEvent,
  TaskStateChangedEvent,
)
@Injectable()
export class StepScriptService
  implements IEventHandler<StepEvent>, OnModuleInit
{
  private readonly live = new Map<string, string>();
  private readonly waits = new Map<string, AbortController>();
  private readonly budgeted = new Set<string>();
  private readonly logger: LoggerPort;

  public constructor(
    @Inject(STEP_SCRIPT_RUN_REPOSITORY)
    private readonly runs: StepScriptRunRepositoryPort,
    private readonly gate: FrozenScriptGateService,
    private readonly flows: FlowService,
    private readonly worktrees: WorktreeService,
    private readonly tasks: TaskService,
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
    private readonly launches: LaunchWaitService,
    private readonly clock: ClockService,
    private readonly secrets: FlowSecretService,
    private readonly variants: VariantService,
    logging: LoggingService,
  ) {
    this.logger = logging.child({ context: "script" });
  }

  public async onModuleInit(): Promise<void> {
    try {
      const left = await this.runs.findRunning();
      const at = this.clock.now();
      for (const run of left) {
        run.end({ ending: "interrupted", ...NOT_RUN, log: run.log, at });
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
    if (event instanceof FlowRunStoppedEvent) {
      const { runId, taskId } = event.props;
      await this.stop(
        this.keysOf(taskId).filter((key) => key.startsWith(`${runId}/`)),
      );
      return;
    }
    await this.started(event.props);
  }

  private keysOf(taskId: string): string[] {
    return [...this.live].flatMap(([key, owner]) =>
      owner === taskId ? [key] : [],
    );
  }

  private async stop(keys: readonly string[]): Promise<void> {
    await Promise.all(
      keys.map(async (key) => {
        this.waits.get(key)?.abort();
        const ended = this.watch.stop(key);
        await this.processes.reapOwner({ kind: "flow-step", id: key });
        await ended;
      }),
    );
  }

  private async started(step: StepStart): Promise<void> {
    const run = StepScriptRunAggregate.open({
      runId: step.runId,
      seq: step.seq,
      round: step.round,
      taskId: step.taskId,
      script: step.script.path,
      at: this.clock.now(),
    });
    if (!this.watch.begin(run.id)) {
      return;
    }
    this.live.set(run.id, step.taskId);
    try {
      await this.runs.save(run);
      const end = await this.ran(run, step);
      await this.ended(run, end);
    } catch (error) {
      this.logger.error("a step script could not run", { err: error });
      await this.ended(run, { ending: "code", ...NOT_RUN }).catch(
        (failure: unknown) => {
          this.logger.error("the end of a step script could not be kept", {
            err: failure,
          });
        },
      );
    }
  }

  private async ran(
    run: StepScriptRunAggregate,
    step: StepStart,
  ): Promise<StepEnd> {
    const after = await this.placeAfterLaunch(run.id, step.taskId);
    if (after.kind === "worktree-failed") {
      return { ending: "worktree-failed", ...NOT_RUN };
    }
    if (
      after.kind === "off" ||
      (await this.tasks.stateOf(step.taskId)) === "off"
    ) {
      return { ending: "stopped", ...NOT_RUN };
    }
    const place = await this.lanes.placeFor(step, after.place);
    const refused = await this.refused(step, place);
    if (refused !== null) {
      return refused;
    }
    if (this.watch.stopped(run.id)) {
      return { ending: "stopped", ...NOT_RUN };
    }
    return this.launched(run, { step, place });
  }

  private async placeAfterLaunch(
    key: string,
    taskId: string,
  ): Promise<StepPlace> {
    const place = await this.worktrees.placeOf(taskId);
    if (place !== null) {
      return { kind: "ready", place };
    }
    const waiting = new AbortController();
    this.waits.set(key, waiting);
    try {
      const settled = await this.worktrees.settled(taskId, waiting.signal);
      if (settled === null) {
        return { kind: "off" };
      }
      if (settled.kind === "failed") {
        return { kind: "worktree-failed" };
      }
      const end = await this.launches.ended(taskId, {
        signal: waiting.signal,
        start: () => Promise.resolve(),
      });
      const ready = end === "off" ? null : await this.worktrees.placeOf(taskId);
      return ready === null ? { kind: "off" } : { kind: "ready", place: ready };
    } catch (error) {
      if (waiting.signal.aborted) {
        return { kind: "off" };
      }
      throw error;
    } finally {
      this.waits.delete(key);
    }
  }

  private contractOf(
    { runKey, stepId, variant, taskId }: StepStart,
    place: WorktreePlace,
  ): Record<string, string> {
    return {
      ...(runKey === null ? {} : { VERDIKT_RUN: runKey }),
      VERDIKT_STEP: stepId,
      VERDIKT_VARIANT: variant?.label ?? "",
      ...(variant === null
        ? {}
        : {
            VERDIKT_ARTIFACTS_DIR: this.variants.artifactsFolderOf({
              worktree: place.path,
              taskId,
              place: variant,
            }),
          }),
    };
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
      this.watch.run(run.id);
      this.watch.take(run.id, {
        stream: "err",
        bytes: new TextEncoder().encode(
          this.stepInputs.secretsLine(secret, "step"),
        ),
      });
      return { ending: "code", ...NOT_RUN };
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
      this.repos.get(place.repoId),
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
          VERDIKT_STEP_RUN_ID: run.id,
          ...this.contractOf(step, place),
        },
        input: JSON.stringify({
          inputs: this.stepInputs.inputsOf(step),
          steps: step.steps,
          task: {
            id: step.taskId,
            branch: views.get(step.taskId)?.branch ?? null,
            worktree: place.path,
            repo: repo.name,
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
    if (this.watch.stopped(run.id)) {
      await this.processes.reap(started.id);
    }
    const exit = await started.exited;
    return {
      ending: this.endingOf({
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
    };
  }

  private endingOf({
    stopped,
    timedOut,
    signal,
  }: {
    stopped: boolean;
    timedOut: boolean;
    signal: string | null;
  }): StepScriptEnding {
    if (stopped) {
      return "stopped";
    }
    if (timedOut) {
      return "timeout";
    }
    return signal === null ? "code" : "signal";
  }

  private async ended(
    run: StepScriptRunAggregate,
    { outputs, ...end }: StepEnd,
  ): Promise<void> {
    try {
      if (run.status === "running") {
        run.end({
          ...end,
          ending: this.budgeted.delete(run.id) ? "budget" : end.ending,
          log: this.watch.close(run.id),
          at: this.clock.now(),
        });
        await this.runs.save(run);
      }
    } finally {
      this.watch.end(run.id);
      this.live.delete(run.id);
      this.budgeted.delete(run.id);
    }
    await this.flows.scriptStepEnded({
      runId: run.runId,
      seq: run.seq,
      status: run.result(),
      outputs,
    });
  }
}
