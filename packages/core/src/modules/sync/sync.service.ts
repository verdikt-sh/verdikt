import { Inject, Injectable } from "@nestjs/common";
import {
  SYNC_ORGANISATION_REPOSITORY,
  type SyncOrganisationRepositoryPort,
} from "@repo/core/modules/sync/database/sync-organisation/sync-organisation.repository.port";
import type { GetSyncStatusResponseDto } from "@repo/core/modules/sync/queries/get-sync-status/get-sync-status.response.dto";
import { SyncRefusalService } from "@repo/core/modules/sync/services/sync-refusal/sync-refusal.service";
import type {
  RefusalNotice,
  WatchRefusalNoticesOptions,
} from "@repo/core/modules/sync/services/sync-refusal/sync-refusal.types";
import { SyncRestoreService } from "@repo/core/modules/sync/services/sync-restore/sync-restore.service";
import {
  SyncStatusService,
  type WatchSyncStatusInput,
  type WatchSyncStatusOptions,
} from "@repo/core/modules/sync/services/sync-status/sync-status.service";

export type {
  RefusalNotice,
  WatchRefusalNoticesOptions,
  WatchSyncStatusInput,
  WatchSyncStatusOptions,
};

@Injectable()
export class SyncService {
  public constructor(
    private readonly statuses: SyncStatusService,
    private readonly restores: SyncRestoreService,
    private readonly refusals: SyncRefusalService,
    @Inject(SYNC_ORGANISATION_REPOSITORY)
    private readonly organisations: SyncOrganisationRepositoryPort,
  ) {}

  public async isAttached(orgId: string): Promise<boolean> {
    const attached = await this.organisations.findAttachedTo(orgId);
    return attached !== null && attached.stage !== "restamping";
  }

  public watchStatus(
    input: WatchSyncStatusInput,
    options: WatchSyncStatusOptions = {},
  ): AsyncGenerator<GetSyncStatusResponseDto> {
    return this.statuses.watch(input, options);
  }

  public watchRefusalNotices(
    options: WatchRefusalNoticesOptions = {},
  ): AsyncGenerator<RefusalNotice> {
    return this.refusals.watch(options);
  }

  public putBackDocuments(taskId: string): Promise<string[] | null> {
    return this.restores.putBack(taskId);
  }
}
