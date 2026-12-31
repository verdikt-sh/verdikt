import { Inject, Injectable } from "@nestjs/common";
import { type IQueryHandler, QueryHandler } from "@nestjs/cqrs";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import { readsChange } from "@repo/server-contract/document-path";

import { AccountsService } from "~/accounts/accounts.service";
import { StorageService } from "~/storage/storage.service";
import {
  SYNC_EPOCH_REPOSITORY,
  type SyncEpochRepositoryPort,
} from "~/sync/database/sync-epoch.repository.port";
import {
  SYNC_REPOSITORY,
  type SyncRepositoryPort,
} from "~/sync/database/sync.repository.port";
import { PullChangesQuery } from "~/sync/queries/pull-changes/pull-changes.query";
import type { PullChangesResponseDto } from "~/sync/queries/pull-changes/pull-changes.response.dto";

const PULL_LARGEST_BYTES = 4 * 1024 * 1024;

@QueryHandler(PullChangesQuery)
@Injectable()
export class PullChangesQueryHandler implements IQueryHandler<PullChangesQuery> {
  public constructor(
    @Inject(SYNC_REPOSITORY) private readonly sync: SyncRepositoryPort,
    @Inject(SYNC_EPOCH_REPOSITORY)
    private readonly epochs: SyncEpochRepositoryPort,
    private readonly accounts: AccountsService,
    private readonly logger: LoggingService,
    @Inject(StorageService)
    private readonly storage: Pick<StorageService, "notePull">,
  ) {}

  public async execute({
    props: { kinds, seen, ...window },
  }: PullChangesQuery): Promise<PullChangesResponseDto> {
    const organizationId = this.accounts.organizationId();
    const page = await this.sync.changesAfter({
      ...window,
      organizationId,
      largestBytes: PULL_LARGEST_BYTES,
    });
    const history =
      seen === null
        ? null
        : await this.epochs.history({
            organizationId,
            memberId: window.memberId,
            seen,
          });
    const wentBack = history?.follows === false;
    if (wentBack) {
      this.logger.warn(
        "a device had seen more than this server holds, so it sends its work again",
      );
    }
    await this.storage.notePull({ wentBack });
    return {
      ...page,
      history,
      changes: page.changes.filter((change) => readsChange(kinds, change)),
    };
  }
}
