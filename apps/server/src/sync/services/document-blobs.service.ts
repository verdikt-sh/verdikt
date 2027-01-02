import { Inject, Injectable } from "@nestjs/common";

import { AccountsService } from "~/accounts/accounts.service";
import { DocumentsService } from "~/documents/documents.service";
import { LONGEST_PRUNE_MS } from "~/storage/storage.service";
import {
  REPLACED_DOCUMENT_REPOSITORY,
  type ReplacedDocumentRepositoryPort,
} from "~/sync/database/replaced-document.repository.port";
import {
  type OrganizationDeletion,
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
    private readonly replaced: Pick<
      ReplacedDocumentRepositoryPort,
      "listLeaving" | "forget"
    >,
  ) {}

  public async eraseUnused(hash: string): Promise<void> {
    const content = { organizationId: this.accounts.organizationId(), hash };
    await this.pruned.whileUnused(content, () =>
      this.documents.eraseBlob(content),
    );
  }

  public async pruneReplaced(prune: OrganizationDeletion): Promise<void> {
    const { archivedBefore, grant } = prune.limits;
    const signal = AbortSignal.timeout(LONGEST_PRUNE_MS);
    if (archivedBefore !== null) {
      await this.forgetLeaving(
        {
          ...prune,
          limits: {
            keep: true,
            maxAgeDays: null,
            maxBytes: null,
            archivedBefore,
            grant,
          },
        },
        signal,
      );
    }
    await this.forgetLeaving(
      { ...prune, limits: { ...prune.limits, archivedBefore: null } },
      signal,
    );
  }

  private async forgetLeaving(
    prune: OrganizationDeletion,
    signal: AbortSignal,
  ): Promise<void> {
    for (const content of await this.replaced.listLeaving(prune)) {
      if (signal.aborted) {
        return;
      }
      const forgotten = await this.replaced.forget({
        content,
        limits: prune.limits,
        erase: () => this.documents.eraseBlob(content),
      });
      if (forgotten !== null) {
        prune.onDeleted(forgotten);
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
