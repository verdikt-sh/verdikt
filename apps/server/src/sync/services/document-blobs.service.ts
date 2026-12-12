import { Injectable } from "@nestjs/common";

import { AccountsService } from "~/accounts/accounts.service";
import { DocumentsService } from "~/documents/documents.service";
import { SyncPruneRepository } from "~/sync/database/sync-prune.repository";

@Injectable()
export class DocumentBlobsService {
  public constructor(
    private readonly pruned: SyncPruneRepository,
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
