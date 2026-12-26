import { setTimeout as delay } from "node:timers/promises";

import {
  type BeforeApplicationShutdown,
  Injectable,
  type OnApplicationBootstrap,
  type OnModuleDestroy,
} from "@nestjs/common";
import { eventLoopTurn } from "@repo/core/libs/async/event-loop-turn";
import { inBatches } from "@repo/core/libs/async/in-batches";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import { CoreConfigService } from "@repo/core/modules/config/config.service";
import { FlowService } from "@repo/core/modules/flow/flow.service";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import { scriptRunIdOf } from "@repo/core/modules/script/domain/script-run/script-run.aggregate";
import { ScriptViewService } from "@repo/core/modules/script/services/script-view/script-view.service";
import { ScriptWatchService } from "@repo/core/modules/script/services/script-watch/script-watch.service";
import { StepPlaceService } from "@repo/core/modules/script/services/step-place/step-place.service";
import { TeardownWaitService } from "@repo/core/modules/script/services/teardown-wait/teardown-wait.service";
import { TaskService } from "@repo/core/modules/task/task.service";

const KEPT_OFF_AT_ONCE = 100;
const FINISHED_AT_ONCE = 10;
const LAST_STARTS_MS = 500;

@Injectable()
export class StartupTurnOffService
  implements OnApplicationBootstrap, OnModuleDestroy, BeforeApplicationShutdown
{
  private readonly logger: LoggerPort;
  private readonly closing = new AbortController();
  private readonly shutdown = new AbortController();
  private finishing = Promise.resolve();

  public constructor(
    private readonly tasks: TaskService,
    private readonly flows: FlowService,
    private readonly teardowns: TeardownWaitService,
    private readonly places: StepPlaceService,
    private readonly views: ScriptViewService,
    private readonly watch: ScriptWatchService,
    private readonly clock: ClockService,
    private readonly config: CoreConfigService,
    logging: LoggingService,
  ) {
    this.logger = logging.child({ context: "script" });
  }

  public async onApplicationBootstrap(): Promise<void> {
    const goingOn = this.flows.tasksOfKeptRuns();
    if (this.config.getHostStart() !== "restart") {
      await this.turnLeftOff(new Set(goingOn));
    }
    void this.goOn(goingOn);
  }

  public async onModuleDestroy(): Promise<void> {
    this.closing.abort();
    try {
      await this.tasks.turnOnUnfinished();
    } catch (error) {
      this.logger.error("the tasks left to turn off could not be turned on", {
        err: error,
      });
    }
    await Promise.race([
      this.finishing,
      delay(LAST_STARTS_MS, null, { ref: false }),
    ]);
  }

  public beforeApplicationShutdown(): void {
    this.shutdown.abort();
  }

  private async goOn(taskIds: readonly string[]): Promise<void> {
    await Promise.all(taskIds.map((taskId) => this.launchAgain(taskId)));
    await this.flows.keptRunsGoOn();
  }

  private async launchAgain(taskId: string): Promise<void> {
    try {
      await this.tasks.turnOn(taskId);
    } catch (error) {
      this.logger.error(
        "the launch of a task that goes on could not be asked for",
        { taskId, err: error },
      );
    }
  }

  private async turnLeftOff(goingOn: ReadonlySet<string>): Promise<void> {
    const since = this.clock.now();
    try {
      const leftOn = await this.tasks.turnedOnIds();
      const turnedOff = await this.turnedOff(
        leftOn.filter((taskId) => !goingOn.has(taskId)),
      );
      this.finishing = this.finish(turnedOff, since);
    } catch (error) {
      this.logger.error("the tasks left on could not be read", { err: error });
    }
  }

  private async turnedOff(leftOn: readonly string[]): Promise<string[]> {
    const turnedOff: string[] = [];
    for (let start = 0; start < leftOn.length; start += KEPT_OFF_AT_ONCE) {
      const group = leftOn.slice(start, start + KEPT_OFF_AT_ONCE);
      turnedOff.push(...(await this.groupTurnedOff(group)));
    }
    return turnedOff;
  }

  private async groupTurnedOff(taskIds: readonly string[]): Promise<string[]> {
    for (const taskId of taskIds) {
      this.places.foundLeftOn(taskId);
    }
    try {
      await this.tasks.turnOffLeftOn(taskIds);
      return [...taskIds];
    } catch (error) {
      const [taskId] = taskIds;
      if (taskIds.length === 1 && taskId !== undefined) {
        this.logger.error(
          "a task left on could not be turned off when Verdikt started",
          { taskId, err: error },
        );
        return [];
      }
    }
    const turnedOff: string[] = [];
    for (const taskId of taskIds) {
      turnedOff.push(...(await this.groupTurnedOff([taskId])));
    }
    return turnedOff;
  }

  private async finish(taskIds: readonly string[], since: Date): Promise<void> {
    await inBatches(taskIds, {
      size: FINISHED_AT_ONCE,
      signal: this.closing.signal,
      map: async (taskId) => {
        await eventLoopTurn();
        await this.finishOne(taskId, since);
      },
    });
  }

  private async finishOne(taskId: string, since: Date): Promise<void> {
    try {
      await this.tasks.finishTurnOff(taskId);
    } catch (error) {
      this.logger.error("the turn off of a task left on could not be told", {
        taskId,
        err: error,
      });
      return;
    }
    await Promise.race([
      this.watch.underWay(scriptRunIdOf(taskId, "teardown")),
      this.followTeardown(taskId, since).catch((error: unknown) => {
        this.logger.error("the teardown of a task left on could not be read", {
          taskId,
          err: error,
        });
      }),
    ]);
  }

  private async followTeardown(taskId: string, since: Date): Promise<void> {
    const end = await this.teardowns.ended(taskId, {
      signal: this.shutdown.signal,
    });
    if (end === "stopped") {
      this.logger.warn(
        "the teardown of a task left on was stopped at its bound when Verdikt started",
        { taskId },
      );
    }
    if (end === "ended" && (await this.teardownFailed(taskId, since))) {
      this.logger.warn(
        "the teardown of a task left on failed when Verdikt started",
        { taskId },
      );
    }
  }

  private async teardownFailed(taskId: string, since: Date): Promise<boolean> {
    const run = await this.views.knownRunOf(scriptRunIdOf(taskId, "teardown"));
    return run?.status === "failed" && run.updatedAt >= since;
  }
}
