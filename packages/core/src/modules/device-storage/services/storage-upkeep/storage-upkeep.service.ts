import {
  type BeforeApplicationShutdown,
  Inject,
  Injectable,
  type OnApplicationBootstrap,
} from "@nestjs/common";
import { CoalescedRun } from "@repo/core/libs/async/coalesced-run";
import type { DatabaseRoom } from "@repo/core/modules/database/database.module";
import { DATABASE_ROOM } from "@repo/core/modules/device-storage/database/device-storage.tables";
import { CustomRulesService } from "@repo/core/modules/device-storage/services/custom-rules/custom-rules.service";
import { PendingRemovalsService } from "@repo/core/modules/device-storage/services/pending-removals/pending-removals.service";
import { RemovalWaitService } from "@repo/core/modules/device-storage/services/removal-wait/removal-wait.service";
import { StorageLimitService } from "@repo/core/modules/device-storage/services/storage-limit/storage-limit.service";
import { TaskStorageSourceService } from "@repo/core/modules/device-storage/services/task-storage-source/task-storage-source.service";
import { LoggingService } from "@repo/core/modules/logging/logging.service";

const FIRST_AFTER_MS = 120_000;

const EVERY_MS = 3_600_000;

@Injectable()
export class StorageUpkeepService
  implements OnApplicationBootstrap, BeforeApplicationShutdown
{
  private timer: NodeJS.Timeout | null = null;
  private readonly passes = new CoalescedRun(() => this.runOnce());
  private latest: Promise<void> = Promise.resolve();
  private isStopped = false;

  public constructor(
    private readonly removals: PendingRemovalsService,
    private readonly wait: RemovalWaitService,
    private readonly rules: CustomRulesService,
    private readonly limit: StorageLimitService,
    private readonly tasks: TaskStorageSourceService,
    @Inject(DATABASE_ROOM) private readonly room: DatabaseRoom,
    private readonly logger: LoggingService,
  ) {}

  public onApplicationBootstrap(): void {
    this.plan(FIRST_AFTER_MS);
  }

  public async beforeApplicationShutdown(): Promise<void> {
    this.isStopped = true;
    if (this.timer !== null) {
      clearTimeout(this.timer);
    }
    await this.latest;
    await this.wait.count();
  }

  public soon(): void {
    void this.run();
  }

  public run(): Promise<void> {
    this.latest = this.passes.run();
    return this.latest;
  }

  private plan(afterMs: number): void {
    if (this.isStopped) {
      return;
    }
    this.timer = setTimeout(() => {
      void this.run().finally(() => {
        this.plan(EVERY_MS);
      });
    }, afterMs);
    this.timer.unref();
  }

  private async runOnce(): Promise<void> {
    for (const step of [
      () => this.removals.removeDue(),
      () => this.removals.settleAll(),
      () => this.rules.remove("due"),
      () => this.limit.makeRoom(),
      () => this.tasks.source?.clearFilesSetAside(),
      () => this.room.giveBack(),
    ]) {
      if (this.isStopped) {
        return;
      }
      try {
        await step();
      } catch (error) {
        this.logger.error("a step of the storage upkeep failed", {
          err: error,
        });
      }
    }
  }
}
