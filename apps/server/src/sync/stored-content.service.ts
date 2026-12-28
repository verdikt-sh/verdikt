import { Inject, Injectable, type OnModuleInit } from "@nestjs/common";
import { ClockService } from "@repo/core/modules/clock/clock.service";

import { AccountsService } from "~/accounts/accounts.service";
import { type StorageLimits, StorageService } from "~/storage/storage.service";
import {
  STORED_CONTENT_REPOSITORY,
  type StoredContentRepositoryPort,
} from "~/sync/database/stored-content.repository.port";
import {
  SYNC_PRUNE_REPOSITORY,
  type OrganizationPrune,
  type SyncPruneRepositoryPort,
} from "~/sync/database/sync-prune.repository.port";
import { DocumentBlobsService } from "~/sync/services/document-blobs.service";

@Injectable()
export class StoredContentService implements OnModuleInit {
  public constructor(
    @Inject(STORED_CONTENT_REPOSITORY)
    private readonly content: StoredContentRepositoryPort,
    @Inject(SYNC_PRUNE_REPOSITORY)
    private readonly pruned: SyncPruneRepositoryPort,
    private readonly blobs: DocumentBlobsService,
    private readonly accounts: AccountsService,
    private readonly clock: ClockService,
    private readonly storage: StorageService,
  ) {}

  public onModuleInit(): void {
    this.storage.register({
      name: "documents",
      measure: () => this.content.documents(this.accounts.organizationId()),
      preview: (limits) =>
        this.pruned.sizeOfLeavingDocuments(this.pruneOf(limits)),
      prune: async (limits) => {
        await this.pruned.pruneDocuments(this.pruneOf(limits));
        await this.blobs.sweep();
      },
    });
    this.storage.register({
      name: "comments",
      measure: () => this.content.comments(this.accounts.organizationId()),
      preview: (limits) =>
        this.pruned.sizeOfLeavingComments(this.pruneOf(limits)),
      prune: (limits) => this.pruned.pruneComments(this.pruneOf(limits)),
    });
  }

  private pruneOf(limits: StorageLimits): OrganizationPrune {
    return {
      organizationId: this.accounts.organizationId(),
      limits,
      now: this.clock.now(),
    };
  }
}
