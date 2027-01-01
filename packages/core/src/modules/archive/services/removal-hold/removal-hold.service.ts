import { Inject, Injectable, type OnModuleInit } from "@nestjs/common";
import {
  ARCHIVE_RUN_REPOSITORY,
  type ArchiveRunRepositoryPort,
} from "@repo/core/modules/archive/database/archive-run/archive-run.repository.port";
import {
  RESTORE_RUN_REPOSITORY,
  type RestoreRunRepositoryPort,
} from "@repo/core/modules/archive/database/restore-run/restore-run.repository.port";
import { DeviceStorageService } from "@repo/core/modules/device-storage/device-storage.service";

const NEEDED_KINDS = [
  "run-code",
  "uncommitted-files",
  "archived-documents",
  "ignored-files",
] as const;

@Injectable()
export class RemovalHoldService implements OnModuleInit {
  public constructor(
    @Inject(ARCHIVE_RUN_REPOSITORY)
    private readonly archives: ArchiveRunRepositoryPort,
    @Inject(RESTORE_RUN_REPOSITORY)
    private readonly restores: RestoreRunRepositoryPort,
    private readonly storage: DeviceStorageService,
  ) {}

  public onModuleInit(): void {
    for (const kind of NEEDED_KINDS) {
      this.storage.holdRemovalWith({ kind, held: (ids) => this.held(ids) });
    }
  }

  private async held(ids: readonly string[]): Promise<ReadonlySet<string>> {
    const [archives, restores] = await Promise.all([
      this.archives.findAll(),
      this.restores.findAll(),
    ]);
    const tasks = new Set([
      ...archives.map(({ taskId }) => taskId),
      ...restores.filter((run) => run.isLive()).map(({ taskId }) => taskId),
    ]);
    return new Set(ids.filter((id) => tasks.has(id.split(":", 1)[0] ?? id)));
  }
}
