import { Inject, Injectable } from "@nestjs/common";
import {
  SYNC_ORGANISATION_REPOSITORY,
  type SyncOrganisationRepositoryPort,
} from "@repo/core/modules/sync/database/sync-organisation/sync-organisation.repository.port";
import type { GetSyncStatusResponseDto } from "@repo/core/modules/sync/queries/get-sync-status/get-sync-status.response.dto";
import { SyncRestoreService } from "@repo/core/modules/sync/services/sync-restore/sync-restore.service";
import {
  SyncStatusService,
  type WatchSyncStatusInput,
  type WatchSyncStatusOptions,
} from "@repo/core/modules/sync/services/sync-status/sync-status.service";

export type { WatchSyncStatusInput, WatchSyncStatusOptions };

@Injectable()
export class SyncService {
  public constructor(
    private readonly statuses: SyncStatusService,
    private readonly restores: SyncRestoreService,
    @Inject(SYNC_ORGANISATION_REPOSITORY)
    private readonly organisations: SyncOrganisationRepositoryPort,
  ) {}

  public async attachedOrganisation(): Promise<string | null> {
    const attached = await this.organisations.findAttached();
    return attached === null || attached.stage === "restamping"
      ? null
      : attached.orgId;
  }

  public watchStatus(
    input: WatchSyncStatusInput,
    options: WatchSyncStatusOptions = {},
  ): AsyncGenerator<GetSyncStatusResponseDto> {
    return this.statuses.watch(input, options);
  }

  public putBackDocuments(taskId: string): Promise<string[] | null> {
    return this.restores.putBack(taskId);
  }
}
