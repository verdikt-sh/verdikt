import { Inject, Injectable, type OnModuleInit } from "@nestjs/common";
import { ClockService } from "@repo/core/modules/clock/clock.service";

import { AccountsService } from "~/accounts/accounts.service";
import { type PruneLimits, StorageService } from "~/storage/storage.service";
import {
  REPLACED_DOCUMENT_REPOSITORY,
  type ReplacedDocumentRepositoryPort,
} from "~/sync/database/replaced-document.repository.port";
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
    @Inject(REPLACED_DOCUMENT_REPOSITORY)
    private readonly replaced: ReplacedDocumentRepositoryPort,
  ) {}

  public onModuleInit(): void {
    this.storage.register({
      name: "documents",
      measure: () => this.content.documents(this.accounts.organizationId()),
      shares: () => this.content.documentShares(this.accounts.organizationId()),
      preview: (limits) =>
        this.pruned.sizeOfLeavingDocuments(this.pruneOf(limits)),
      prune: async (limits, onDeleted) => {
        await this.pruned.pruneDocuments({
          ...this.pruneOf(limits),
          onDeleted,
        });
        await this.blobs.sweep();
      },
    });
    this.storage.register({
      name: "comments",
      measure: () => this.content.comments(this.accounts.organizationId()),
      shares: () => this.content.commentShares(this.accounts.organizationId()),
      preview: (limits) =>
        this.pruned.sizeOfLeavingComments(this.pruneOf(limits)),
      prune: (limits, onDeleted) =>
        this.pruned.pruneComments({ ...this.pruneOf(limits), onDeleted }),
    });
    this.storage.register({
      name: "replaced-documents",
      measure: () => this.replaced.stored(this.accounts.organizationId()),
      shares: () => this.replaced.shares(this.accounts.organizationId()),
      preview: (limits) => this.replaced.sizeOfLeaving(this.pruneOf(limits)),
      prune: (limits, onDeleted) =>
        this.blobs.pruneReplaced({ ...this.pruneOf(limits), onDeleted }),
    });
    this.storage.registerFixed({
      name: "tasks",
      measure: () => this.content.tasks(),
    });
    this.storage.registerFixed({
      name: "automations",
      measure: () => this.content.automations(),
    });
    this.storage.registerTasks({
      find: (ids) =>
        this.content.findTasks(this.accounts.organizationId(), ids),
    });
  }

  private pruneOf(limits: PruneLimits): OrganizationPrune {
    return {
      organizationId: this.accounts.organizationId(),
      limits,
      now: this.clock.now(),
    };
  }
}
