import { Inject, Injectable } from "@nestjs/common";

import { AccountsService } from "~/accounts/accounts.service";
import { DocumentsService } from "~/documents/documents.service";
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
  ) {}

  public async eraseUnused(hash: string): Promise<void> {
    const content = { organizationId: this.accounts.organizationId(), hash };
    await this.pruned.whileUnused(content, () =>
      this.documents.eraseBlob(content),
    );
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
