import { Inject, Injectable } from "@nestjs/common";
import { EventsHandler, type IEventHandler } from "@nestjs/cqrs";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import { PortService } from "@repo/core/modules/port/port.service";
import { RepoService } from "@repo/core/modules/repo/repo.service";
import {
  SCRIPT_DISK_PORT,
  type ScriptDiskPort,
  type ScriptFile,
} from "@repo/core/modules/script/adapters/script-disk/script-disk.port";
import {
  SCRIPT_RUN_REPOSITORY,
  type ScriptRunRepositoryPort,
} from "@repo/core/modules/script/database/script-run/script-run.repository.port";
import {
  ScriptRunAggregate,
  scriptRunIdOf,
} from "@repo/core/modules/script/domain/script-run/script-run.aggregate";
import { ScriptInterpreterDomainService } from "@repo/core/modules/script/domain/services/script-interpreter/script-interpreter.domain-service";
import { WorktreeEnvironmentDomainService } from "@repo/core/modules/script/domain/services/worktree-environment/worktree-environment.domain-service";
import type {
  ScriptRunChangeResponseDto,
  ScriptRunResponseDto,
} from "@repo/core/modules/script/mappers/script-run.response.dto";
import type { StepScriptRunResponseDto } from "@repo/core/modules/script/mappers/step-script-run.response.dto";
import type { ScriptName } from "@repo/core/modules/script/script.config";
import {
  type LaunchEnd,
  type LaunchWait,
  LaunchWaitService,
} from "@repo/core/modules/script/services/launch-wait/launch-wait.service";
import {
  LiveScriptService,
  type LiveScripts,
  type WatchLiveOptions,
} from "@repo/core/modules/script/services/live-script/live-script.service";
import { ScriptRunnerService } from "@repo/core/modules/script/services/script-runner/script-runner.service";
import {
  ScriptRunningService,
  type TaskRunning,
  type TaskRunningChange,
  type TaskRunningChanges,
  type WatchRunningOptions,
} from "@repo/core/modules/script/services/script-running/script-running.service";
import {
  ScriptViewService,
  type WatchScriptRunInput,
} from "@repo/core/modules/script/services/script-view/script-view.service";
import { ScriptWatchService } from "@repo/core/modules/script/services/script-watch/script-watch.service";
import {
  type ShellPlace,
  type ShellPlaceInput,
  ShellPlaceService,
} from "@repo/core/modules/script/services/shell-place/shell-place.service";
import {
  type StepScriptInput,
  StepScriptViewService,
} from "@repo/core/modules/script/services/step-script/step-script-view.service";
import {
  StepTestService,
  type StepTestTarget,
  type StepTestView,
  type WatchStepTestOptions,
} from "@repo/core/modules/script/services/step-test/step-test.service";
import {
  type TeardownEnd,
  TeardownWaitService,
} from "@repo/core/modules/script/services/teardown-wait/teardown-wait.service";
import { TaskService } from "@repo/core/modules/task/task.service";
import { TrustService } from "@repo/core/modules/trust/trust.service";
import { CheckoutReadyEvent } from "@repo/core/modules/worktree/domain/worktree/checkout-ready.event";
import { WorktreeReadyEvent } from "@repo/core/modules/worktree/domain/worktree/worktree-ready.event";
import {
  type WorktreePlace,
  WorktreeService,
} from "@repo/core/modules/worktree/worktree.service";

export type {
  ScriptName,
  TaskRunning,
  TaskRunningChange,
  TaskRunningChanges,
  WatchRunningOptions,
};

export type {
  ShellPlace,
  ShellPlaceInput,
} from "@repo/core/modules/script/services/shell-place/shell-place.service";
export type { StepScriptRunResponseDto } from "@repo/core/modules/script/mappers/step-script-run.response.dto";
export type {
  StepScriptInput,
  WatchStepScriptInput,
} from "@repo/core/modules/script/services/step-script/step-script-view.service";

export interface ScriptInput {
  taskId: string;
  script: ScriptName;
}

export interface TrustScriptInput extends ScriptInput {
  fingerprint: string;
}

export type WatchScriptInput = WatchScriptRunInput;

interface ScriptPlace {
  place: WorktreePlace;
  root: string;
  file: ScriptFile;
}

@EventsHandler(WorktreeReadyEvent, CheckoutReadyEvent)
@Injectable()
export class ScriptService implements IEventHandler<
  WorktreeReadyEvent | CheckoutReadyEvent
> {
  private readonly logger: LoggerPort;

  public constructor(
    private readonly worktrees: WorktreeService,
    private readonly repos: RepoService,
    private readonly ports: PortService,
    private readonly trust: TrustService,
    @Inject(SCRIPT_DISK_PORT) private readonly disk: ScriptDiskPort,
    @Inject(SCRIPT_RUN_REPOSITORY)
    private readonly runs: ScriptRunRepositoryPort,
    private readonly runner: ScriptRunnerService,
    private readonly watch: ScriptWatchService,
    private readonly views: ScriptViewService,
    private readonly interpreters: ScriptInterpreterDomainService,
    private readonly environments: WorktreeEnvironmentDomainService,
    private readonly clock: ClockService,
    private readonly tasks: TaskService,
    private readonly launches: LaunchWaitService,
    private readonly teardowns: TeardownWaitService,
    private readonly running: ScriptRunningService,
    private readonly live: LiveScriptService,
    private readonly steps: StepScriptViewService,
    private readonly tests: StepTestService,
    private readonly shells: ShellPlaceService,
    logging: LoggingService,
  ) {
    this.logger = logging.child({ context: "script" });
  }

  public async handle(
    event: WorktreeReadyEvent | CheckoutReadyEvent,
  ): Promise<void> {
    try {
      await this.start({ taskId: event.taskId, script: "launch" });
    } catch (error) {
      this.logger.error("launch could not be run on a ready worktree", {
        err: error,
      });
      await this.failUnprepared({ taskId: event.taskId, script: "launch" });
    }
  }

  public async run(
    taskId: string,
    script: ScriptName,
  ): Promise<ScriptRunResponseDto> {
    await this.start({ taskId, script });
    return this.views.view(taskId, script);
  }

  public async runHeld(input: ScriptInput): Promise<void> {
    this.watch.resume(scriptRunIdOf(input.taskId, input.script));
    try {
      await this.prepare(input, { byTurn: true });
    } catch (error) {
      this.logger.error(`${input.script} could not be run on a turned task`, {
        err: error,
      });
      await this.failUnprepared(input);
    }
  }

  public async approve({
    taskId,
    script,
    fingerprint,
  }: TrustScriptInput): Promise<ScriptRunResponseDto> {
    const key = scriptRunIdOf(taskId, script);
    if (!this.watch.begin(key)) {
      return this.views.view(taskId, script);
    }
    let approved: ScriptPlace | null = null;
    try {
      if (await this.refused({ taskId, script })) {
        this.watch.end(key);
        return await this.views.view(taskId, script);
      }
      const run = await this.runOf({ taskId, script });
      if (run.status !== "waiting") {
        this.watch.end(key);
        return await this.views.view(taskId, script);
      }
      const found = await this.read({ taskId, script });
      approved = (await this.decide({ found, run, shown: fingerprint }))
        ? found
        : null;
    } catch (error) {
      this.watch.end(key);
      throw error;
    }
    if (approved !== null) {
      await this.runWaiting({ taskId, script, root: approved.root });
    }
    return this.views.view(taskId, script);
  }

  public async decline({
    taskId,
    script,
  }: ScriptInput): Promise<ScriptRunResponseDto> {
    const key = scriptRunIdOf(taskId, script);
    if (!this.watch.begin(key)) {
      return this.views.view(taskId, script);
    }
    try {
      await this.views.placeOf(taskId);
      const known = await this.views.knownRunOf(key);
      if (known === null || known.status === "waiting") {
        const run =
          known ??
          ScriptRunAggregate.open({ taskId, script, at: this.clock.now() });
        run.decline(this.clock.now());
        await this.save(run);
      }
    } finally {
      this.watch.end(key);
    }
    return this.views.view(taskId, script);
  }

  public stop(taskId: string): Promise<void> {
    return this.runner.stop(taskId);
  }

  public async stopped({
    taskId,
    script,
  }: ScriptInput): Promise<ScriptRunResponseDto> {
    const id = scriptRunIdOf(taskId, script);
    if (this.watch.status(id) !== null) {
      await this.runner.stopScript(id);
    }
    return this.views.view(taskId, script);
  }

  public teardownEnded(
    taskId: string,
    wait: { signal: AbortSignal },
  ): Promise<TeardownEnd> {
    return this.teardowns.ended(taskId, wait);
  }

  public async isThere({ taskId, script }: ScriptInput): Promise<boolean> {
    const place = await this.worktrees.placeOf(taskId);
    if (place === null || !(await this.worktrees.ownsFolder(taskId))) {
      return false;
    }
    const file = await this.disk.read({
      worktree: place.path,
      path: this.interpreters.pathOf(script),
    });
    return file.kind !== "absent";
  }

  public shellPlace(input: ShellPlaceInput): Promise<ShellPlace> {
    return this.shells.placeOf(input);
  }

  public shown(path: string): string {
    return this.disk.shown(path);
  }

  public runningOf(taskId: string): Promise<TaskRunning> {
    return this.running.runningOf(taskId);
  }

  public watchRunning(
    options: WatchRunningOptions,
  ): AsyncGenerator<TaskRunningChanges> {
    return this.running.changes(options);
  }

  public watchLive(options: WatchLiveOptions): AsyncGenerator<LiveScripts> {
    return this.live.watchLive(options);
  }

  public launchEnded(taskId: string, wait: LaunchWait): Promise<LaunchEnd> {
    return this.launches.ended(taskId, wait);
  }

  public watchRun(
    input: WatchScriptInput,
  ): AsyncGenerator<ScriptRunChangeResponseDto> {
    return this.views.watchRun(input);
  }

  public step(
    input: StepScriptInput,
  ): Promise<StepScriptRunResponseDto | null> {
    return this.steps.view(input);
  }

  public watchStep(
    ...watched: Parameters<StepScriptViewService["watchStep"]>
  ): AsyncGenerator<StepScriptRunResponseDto> {
    return this.steps.watchStep(...watched);
  }

  public watchStepTest(
    target: StepTestTarget,
    options: WatchStepTestOptions = {},
  ): AsyncGenerator<StepTestView> {
    return this.tests.watch(target, options);
  }

  private async decide({
    found,
    run,
    shown,
  }: {
    found: ScriptPlace;
    run: ScriptRunAggregate;
    shown: string | null;
  }): Promise<boolean> {
    const { file, place, root } = found;
    if (await this.endedAsStopped(run)) {
      return false;
    }
    if (file.kind !== "found") {
      this.close(run, file.kind === "absent");
      await this.save(run);
      this.watch.end(run.id);
      return false;
    }
    const input = { root, script: run.script, content: file.content };
    const answer =
      shown === null
        ? await this.trust.check(input)
        : await this.trust.approve({ ...input, fingerprint: shown });
    if (await this.endedAsStopped(run)) {
      return false;
    }
    if (answer.trusted === null) {
      run.wait(this.clock.now());
      await this.save(run);
      this.watch.end(run.id);
      return false;
    }
    const range = await this.ports.claim(run.taskId);
    await this.runner.launch(answer.trusted, {
      run,
      worktree: place.path,
      environment: this.environments.environmentOf(range),
    });
    return shown !== null;
  }

  private async start(input: ScriptInput): Promise<void> {
    if (this.watch.begin(scriptRunIdOf(input.taskId, input.script))) {
      await this.prepare(input, { byTurn: false });
    }
  }

  private async prepare(
    input: ScriptInput,
    { byTurn }: { byTurn: boolean },
  ): Promise<void> {
    const key = scriptRunIdOf(input.taskId, input.script);
    try {
      if (
        (await this.refused(input, { byTurn })) ||
        (byTurn && (await this.worktrees.placeOf(input.taskId)) === null)
      ) {
        this.watch.end(key);
        return;
      }
      const found = await this.read(input);
      const run = await this.runOf(input);
      await this.decide({ found, run, shown: null });
    } catch (error) {
      this.watch.end(key);
      throw error;
    }
  }

  private async refused(
    { taskId, script }: { taskId: string; script: ScriptName | "shell" },
    { byTurn = false }: { byTurn?: boolean } = {},
  ): Promise<boolean> {
    if (byTurn && script === "teardown") {
      return false;
    }
    const state = await this.tasks.stateOf(taskId);
    return script === "teardown" ? state === "on" : state === "off";
  }

  private async failUnprepared(input: ScriptInput): Promise<void> {
    const key = scriptRunIdOf(input.taskId, input.script);
    if (!this.watch.begin(key)) {
      return;
    }
    try {
      const run = await this.runOf(input);
      run.fail({ failure: "prepare", at: this.clock.now() });
      await this.save(run);
    } catch (error) {
      this.logger.error("a script that could not be prepared was not kept", {
        err: error,
      });
    } finally {
      this.watch.end(key);
    }
  }

  private async endedAsStopped(run: ScriptRunAggregate): Promise<boolean> {
    if (!this.watch.stopped(run.id)) {
      return false;
    }
    run.fail({ failure: "stopped", at: this.clock.now() });
    await this.save(run);
    this.watch.end(run.id);
    return true;
  }

  private async save(run: ScriptRunAggregate): Promise<void> {
    await this.runs.save(run);
    this.watch.written(run.id);
  }

  private close(run: ScriptRunAggregate, absent: boolean): void {
    if (absent) {
      run.miss(this.clock.now());
    } else {
      run.fail({ failure: "unreadable", at: this.clock.now() });
    }
  }

  private async runWaiting({
    taskId,
    script,
    root,
  }: ScriptInput & { root: string }): Promise<void> {
    const waiting = await this.runs.findWaiting();
    for (const other of waiting) {
      if (other.script !== script || other.taskId === taskId) {
        continue;
      }
      const place = await this.worktrees.repoPlaceOf(other.taskId);
      if (place === null) {
        continue;
      }
      const repo = await this.repos.get(place.repoId);
      if (repo.root === root) {
        this.start({ taskId: other.taskId, script }).catch((error: unknown) => {
          this.logger.error(
            "a script waiting for the same trust could not run",
            {
              err: error,
            },
          );
        });
      }
    }
  }

  private async read({ taskId, script }: ScriptInput): Promise<ScriptPlace> {
    const place = await this.views.placeOf(taskId);
    const root =
      place.repoId === null
        ? place.path
        : (await this.repos.get(place.repoId)).root;
    const file: ScriptFile = (await this.worktrees.ownsFolder(taskId))
      ? await this.disk.read({
          worktree: place.path,
          path: this.interpreters.pathOf(script),
        })
      : { kind: "absent" };
    return { place, root, file };
  }

  private async runOf({
    taskId,
    script,
  }: ScriptInput): Promise<ScriptRunAggregate> {
    const known = await this.views.knownRunOf(scriptRunIdOf(taskId, script));
    return (
      known ?? ScriptRunAggregate.open({ taskId, script, at: this.clock.now() })
    );
  }
}
