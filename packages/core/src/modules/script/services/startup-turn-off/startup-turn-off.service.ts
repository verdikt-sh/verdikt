import {
  type BeforeApplicationShutdown,
  Injectable,
  type OnApplicationBootstrap,
} from "@nestjs/common";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import { CoreConfigService } from "@repo/core/modules/config/config.service";
import { FlowService } from "@repo/core/modules/flow/flow.service";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import { scriptRunIdOf } from "@repo/core/modules/script/domain/script-run/script-run.aggregate";
import { ScriptViewService } from "@repo/core/modules/script/services/script-view/script-view.service";
import { StepPlaceService } from "@repo/core/modules/script/services/step-place/step-place.service";
import { TeardownWaitService } from "@repo/core/modules/script/services/teardown-wait/teardown-wait.service";
import { TaskService } from "@repo/core/modules/task/task.service";

@Injectable()
export class StartupTurnOffService
  implements OnApplicationBootstrap, BeforeApplicationShutdown
{
  private readonly logger: LoggerPort;
  private readonly shutdown = new AbortController();

  public constructor(
    private readonly tasks: TaskService,
    private readonly flows: FlowService,
    private readonly teardowns: TeardownWaitService,
    private readonly places: StepPlaceService,
    private readonly views: ScriptViewService,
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
    try {
      const leftOn = await this.tasks.turnedOnIds();
      await Promise.all(
        leftOn
          .filter((taskId) => !goingOn.has(taskId))
          .map((taskId) => this.turnOff(taskId)),
      );
    } catch (error) {
      this.logger.error("the tasks left on could not be read", { err: error });
    }
  }

  private async turnOff(taskId: string): Promise<void> {
    const since = this.clock.now();
    this.places.foundLeftOn(taskId);
    try {
      await this.tasks.turnOff(taskId);
    } catch (error) {
      this.logger.error(
        "a task left on could not be turned off when Verdikt started",
        { taskId, err: error },
      );
    }
    this.followTeardown(taskId, since).catch((error: unknown) => {
      this.logger.error("the teardown of a task left on could not be read", {
        taskId,
        err: error,
      });
    });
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
