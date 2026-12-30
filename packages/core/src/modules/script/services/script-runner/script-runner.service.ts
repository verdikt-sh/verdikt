import { Inject, Injectable, type OnModuleInit } from "@nestjs/common";
import { EventBus } from "@nestjs/cqrs";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import type { ProcessExit } from "@repo/core/modules/process/adapters/process/process.port";
import {
  type OutputPiece,
  ProcessService,
} from "@repo/core/modules/process/process.service";
import {
  SCRIPT_RUN_REPOSITORY,
  type ScriptRunRepositoryPort,
} from "@repo/core/modules/script/database/script-run/script-run.repository.port";
import { ScriptRunStartedEvent } from "@repo/core/modules/script/domain/script-run/script-run-started.event";
import {
  type ScriptLog,
  type ScriptRunAggregate,
  scriptRunIdOf,
} from "@repo/core/modules/script/domain/script-run/script-run.aggregate";
import { CommandNotFoundDomainService } from "@repo/core/modules/script/domain/services/command-not-found/command-not-found.domain-service";
import { ScriptInterpreterDomainService } from "@repo/core/modules/script/domain/services/script-interpreter/script-interpreter.domain-service";
import { SCRIPT_NAMES } from "@repo/core/modules/script/script.config";
import { LaneScriptService } from "@repo/core/modules/script/services/lane-script/lane-script.service";
import { LiveScriptService } from "@repo/core/modules/script/services/live-script/live-script.service";
import { ScriptProgressService } from "@repo/core/modules/script/services/script-progress/script-progress.service";
import { ScriptWatchService } from "@repo/core/modules/script/services/script-watch/script-watch.service";
import type { TrustedWorkspace } from "@repo/core/modules/trust/trust.service";

export interface LaunchScriptInput {
  run: ScriptRunAggregate;
  worktree: string;
  environment: Record<string, string>;
}

interface ScriptExit {
  code: number | null;
  signal: string | null;
  started: boolean;
}

interface ScriptEnd extends ScriptExit {
  path: string | null;
}

const NOT_STARTED: ScriptEnd = {
  code: null,
  signal: null,
  started: false,
  path: null,
};

function scriptExitOf(exit: ProcessExit): ScriptExit {
  return { code: exit.code, signal: exit.signal, started: exit.error === null };
}

@Injectable()
export class ScriptRunnerService implements OnModuleInit {
  private readonly logger: LoggerPort;
  private readonly processIds = new Map<string, string>();

  public constructor(
    private readonly processes: ProcessService,
    private readonly interpreters: ScriptInterpreterDomainService,
    private readonly notFound: CommandNotFoundDomainService,
    private readonly watch: ScriptWatchService,
    private readonly lanes: LaneScriptService,
    private readonly progress: ScriptProgressService,
    private readonly live: LiveScriptService,
    @Inject(SCRIPT_RUN_REPOSITORY)
    private readonly runs: ScriptRunRepositoryPort,
    private readonly clock: ClockService,
    private readonly events: EventBus,
    logging: LoggingService,
  ) {
    this.logger = logging.child({ context: "script" });
  }

  public async onModuleInit(): Promise<void> {
    try {
      await this.failInterrupted();
    } catch (error) {
      this.logger.error(
        "the scripts a stopped host left running could not be marked",
        { err: error },
      );
    }
  }

  public async failInterrupted(): Promise<void> {
    const left = await this.runs.findRunning();
    if (left.length === 0) {
      return;
    }
    for (const run of left) {
      this.interrupted(run, { log: run.log, at: run.updatedAt });
    }
    await this.runs.save(left);
  }

  private interrupted(
    run: ScriptRunAggregate,
    { log, at }: { log: ScriptLog | null; at: Date },
  ): void {
    run.fail({
      failure: "interrupted",
      exitCode: null,
      signal: null,
      pathSeen: null,
      log,
      at,
    });
  }

  public async stop(taskId: string): Promise<void> {
    const ends = SCRIPT_NAMES.map(async (script) =>
      this.watch.stop(scriptRunIdOf(taskId, script)),
    );
    await Promise.all([
      this.processes.reapOwner({ kind: "worktree", id: taskId }),
      this.lanes.stopOf(taskId),
    ]);
    await Promise.all(ends);
  }

  public async stopScript(id: string): Promise<void> {
    const ended = this.watch.stop(id);
    const processId = this.processIds.get(id);
    if (processId !== undefined) {
      await this.processes.reap(processId);
    }
    await ended;
  }

  public async launch(
    trusted: TrustedWorkspace,
    { run, worktree, environment }: LaunchScriptInput,
  ): Promise<void> {
    if (this.watch.stopped(run.id)) {
      await this.finish(run, NOT_STARTED);
      return;
    }
    const { command, args } = this.interpreters.interpreterOf({
      content: trusted.content,
      path: this.interpreters.pathOf(run.script),
    });
    run.start({ fingerprint: trusted.fingerprint, at: this.clock.now() });
    await this.runs.save(run);
    this.watch.written(run.id);
    this.watch.run(run.id);
    if (run.script === "launch") {
      this.live.started({
        id: run.id,
        taskId: run.taskId,
        script: this.interpreters.pathOf(run.script),
      });
    }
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
    try {
      const started = await this.processes.start({
        owner: { kind: "worktree", id: run.taskId },
        command,
        args,
        cwd: worktree,
        env: environment,
        afterExit: run.script === "teardown" ? "reap" : "keep",
        onOutput: (piece: OutputPiece) => {
          this.watch.take(run.id, piece);
        },
      });
      this.processIds.set(run.id, started.id);
      if (this.watch.stopped(run.id)) {
        this.processes.reap(started.id).catch((error: unknown) => {
          this.logger.error(
            "a script stopped while it started was not killed",
            { taskId: run.taskId, script: run.script, err: error },
          );
        });
      }
      this.events.publish(
        new ScriptRunStartedEvent(run.taskId, run.script, trusted.fingerprint),
      );
      const path = started.environment.PATH ?? null;
      started.exited
        .then((exit) => this.finish(run, { ...scriptExitOf(exit), path }))
        .catch((error: unknown) => {
          this.logger.error("the end of a script could not be read", {
            taskId: run.taskId,
            script: run.script,
            err: error,
          });
          return this.endUnread(run);
        });
    } catch (error) {
      this.logger.warn("a script could not be started", {
        taskId: run.taskId,
        script: run.script,
        err: error,
      });
      await this.finish(run, NOT_STARTED);
    }
  }

  private async finish(
    run: ScriptRunAggregate,
    exit: ScriptEnd,
  ): Promise<void> {
    this.live.ended(run.id);
    this.processIds.delete(run.id);
    if (this.progress.isQuitting()) {
      this.watch.end(run.id);
      return;
    }
    await this.progress.forget(run.id);
    const log = this.watch.close(run.id);
    const stopped = this.watch.stopped(run.id);
    const at = this.clock.now();
    if (exit.code === 0 && !stopped) {
      run.pass({ log, at });
    } else {
      run.fail({
        failure: stopped ? "stopped" : this.failureOf(exit),
        exitCode: exit.code,
        signal: exit.signal,
        pathSeen: this.notFound.pathToShow({
          exitCode: exit.code,
          path: exit.path,
        }),
        log,
        at,
      });
    }
    await this.kept(run);
    this.failureTold(run);
  }

  private async endUnread(run: ScriptRunAggregate): Promise<void> {
    this.live.ended(run.id);
    this.processIds.delete(run.id);
    await this.progress.forget(run.id);
    run.fail({
      failure: "exit",
      exitCode: null,
      signal: null,
      pathSeen: null,
      log: run.log,
      at: this.clock.now(),
    });
    await this.kept(run);
    this.failureTold(run);
  }

  private failureTold(run: ScriptRunAggregate): void {
    const failed = run.failureToTell();
    if (failed !== null) {
      this.events.publish(failed);
    }
  }

  private async kept(run: ScriptRunAggregate): Promise<void> {
    try {
      await this.runs.save(run);
      this.watch.written(run.id);
    } catch (error) {
      this.logger.error("the end of a script could not be kept", {
        taskId: run.taskId,
        script: run.script,
        err: error,
      });
      this.watch.keepUnwritten(run);
    } finally {
      this.watch.end(run.id);
    }
  }

  private failureOf(exit: ScriptExit): "exit" | "signal" | "spawn" {
    if (!exit.started) {
      return "spawn";
    }
    return exit.signal === null ? "exit" : "signal";
  }
}
