import { Inject, Injectable } from "@nestjs/common";

import { AccountsService } from "~/accounts/accounts.service";
import { DocumentsService } from "~/documents/documents.service";
import { LONGEST_PRUNE_MS, type OnDeleted } from "~/storage/storage.service";
import {
  REPLACED_DOCUMENT_REPOSITORY,
  type ReplacedDocumentRepositoryPort,
} from "~/sync/database/replaced-document.repository.port";
import {
  SYNC_PRUNE_REPOSITORY,
  type SyncPruneRepositoryPort,
} from "~/sync/database/sync-prune.repository.port";

@Injectable()
export class DocumentBlobsService {
  public constructor(
    @Inject(SYNC_PRUNE_REPOSITORY)
    private readonly pruned: SyncPruneRepositoryPort,
    private readonly documents: DocumentsService,
    private readonly accounts: AccountsService,
    @Inject(REPLACED_DOCUMENT_REPOSITORY)
    private readonly replaced: ReplacedDocumentRepositoryPort,
  ) {}

  public async eraseUnused(hash: string): Promise<void> {
    const content = { organizationId: this.accounts.organizationId(), hash };
    await this.pruned.whileUnused(content, () =>
      this.documents.eraseBlob(content),
    );
  }

  public async eraseReplaced(
    before: Date,
    onDeleted: OnDeleted,
  ): Promise<void> {
    const signal = AbortSignal.timeout(LONGEST_PRUNE_MS);
    const organizationId = this.accounts.organizationId();
    const replaced = await this.replaced.listReplaced({
      organizationId,
      before,
    });
    for (const content of replaced) {
      if (signal.aborted) {
        return;
      }
      const forgotten = await this.replaced.forget(content, () =>
        this.documents.eraseBlob(content),
      );
      if (forgotten !== null) {
        onDeleted(forgotten);
      }
    }
  }

  public async sweep(): Promise<void> {
    const organizationId = this.accounts.organizationId();
    for (const hash of await this.pruned.listUnusedHashes(organizationId)) {
      if (await this.documents.hasBlob({ organizationId, hash })) {
        await this.eraseUnused(hash);
      }
    }
  }
}
