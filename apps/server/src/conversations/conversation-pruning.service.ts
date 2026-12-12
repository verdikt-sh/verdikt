import { Inject, Injectable } from "@nestjs/common";
import { ClockService } from "@repo/core/modules/clock/clock.service";

import { AccountsService } from "~/accounts/accounts.service";
import {
  type ConversationPrune,
  ConversationPruningRepository,
  type CopyTrim,
  sizeOf,
} from "~/conversations/database/conversation-pruning.repository";
import {
  chunkKeyOf,
  copyFolderOf,
} from "~/conversations/domain/conversation-copy/chunk-key";
import {
  BLOB_STORE_PORT,
  type BlobStorePort,
} from "~/documents/adapters/blob-store/blob-store.port";
import type {
  StorageLimits,
  StoragePolicy,
  StoredSize,
} from "~/storage/storage.service";

export interface ArrivedChunk {
  copyId: string;
  storedSize: number;
  policy: StoragePolicy;
}

@Injectable()
export class ConversationPruningService {
  public constructor(
    private readonly copies: ConversationPruningRepository,
    @Inject(BLOB_STORE_PORT) private readonly blobs: BlobStorePort,
    private readonly accounts: AccountsService,
    private readonly clock: ClockService,
  ) {}

  public preview(limits: StorageLimits): Promise<StoredSize> {
    return this.copies.findLeaving(this.pruneOf(limits));
  }

  public async prune(limits: StorageLimits): Promise<void> {
    const prune = this.pruneOf(limits);
    for (const copyId of await this.copies.listOldest(prune)) {
      const freed = await this.trim({ copyId, prune, budget: null });
      if (freed === 0 && (await this.copies.findLeaving(prune)).count === 0) {
        break;
      }
    }
    await this.sweep(prune.organizationId);
  }

  public async makeRoom({
    copyId,
    storedSize,
    policy: { maxBytes, confirmed },
  }: ArrivedChunk): Promise<void> {
    if (maxBytes === null || (await this.isUnder(maxBytes))) {
      return;
    }
    const prune = this.pruneOf(
      { keep: true, maxAgeDays: null, maxBytes },
      copyId,
    );
    let budget = confirmed ? null : storedSize;
    for (const oldest of await this.copies.listOldest(prune)) {
      const freed = await this.trim({ copyId: oldest, prune, budget });
      budget = budget === null ? null : budget - freed;
      if ((budget !== null && budget <= 0) || (await this.isUnder(maxBytes))) {
        return;
      }
    }
  }

  private async isUnder(maxBytes: number): Promise<boolean> {
    const bytes = await this.copies.countBytes(this.accounts.organizationId());
    return bytes <= maxBytes;
  }

  private pruneOf(
    limits: StorageLimits,
    newestCopyId: string | null = null,
  ): ConversationPrune {
    return {
      organizationId: this.accounts.organizationId(),
      limits,
      now: this.clock.now(),
      newestCopyId,
    };
  }

  private async trim(trim: CopyTrim): Promise<number> {
    const { organizationId } = trim.prune;
    const trimmed = await this.copies.trim(trim);
    for (const { seq, hash } of trimmed) {
      await this.blobs.delete(
        chunkKeyOf({ organizationId, copyId: trim.copyId, seq, hash }),
      );
    }
    return sizeOf(trimmed);
  }

  private async sweep(organizationId: string): Promise<void> {
    for (const copyId of await this.copies.listEmptied(organizationId)) {
      await this.copies.whileEmpty(copyId, () =>
        this.blobs.deletePrefix(copyFolderOf({ organizationId, copyId })),
      );
    }
  }
}
