import { Inject, Injectable } from "@nestjs/common";
import { ClockService } from "@repo/core/modules/clock/clock.service";

import { AccountsService } from "~/accounts/accounts.service";
import { BlobStoreService } from "~/blob-store/blob-store.service";
import {
  CONVERSATION_PRUNING_REPOSITORY,
  type ConversationPrune,
  type CopyTrim,
  type ConversationPruningRepositoryPort,
} from "~/conversations/database/conversation-pruning.repository.port";
import {
  chunkKeyOf,
  copyFolderOf,
} from "~/conversations/domain/conversation-copy/chunk-key";
import { sizeOf } from "~/conversations/domain/conversation-copy/trimmed-chunk";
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

export interface MemberTask {
  memberId: string;
  taskId: string;
}

@Injectable()
export class ConversationPruningService {
  public constructor(
    @Inject(CONVERSATION_PRUNING_REPOSITORY)
    private readonly copies: ConversationPruningRepositoryPort,
    private readonly blobs: BlobStoreService,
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

  public async deleteCopiesOfTask({
    memberId,
    taskId,
  }: MemberTask): Promise<void> {
    const organizationId = this.accounts.organizationId();
    const emptied = await this.copies.emptyCopiesOfTask(
      { organizationId, owner: memberId, taskId },
      this.clock.now(),
    );
    await this.deleteCopies(organizationId, emptied);
  }

  public deleteCopy(copyId: string): Promise<void> {
    return this.deleteCopies(this.accounts.organizationId(), [copyId]);
  }

  private async deleteCopies(
    organizationId: string,
    copyIds: readonly string[],
  ): Promise<void> {
    const errors: unknown[] = [];
    for (const copyId of copyIds) {
      try {
        await this.copies.deleteCopy(copyId, () =>
          this.eraseFolder(organizationId, copyId),
        );
      } catch (error) {
        errors.push(error);
      }
    }
    if (errors.length > 0) {
      throw new AggregateError(
        errors,
        "conversation copies being deleted could not be erased",
      );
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
    await this.deleteCopies(
      organizationId,
      await this.copies.listBeingDeleted(organizationId),
    );
    for (const copyId of await this.copies.listEmptied(organizationId)) {
      await this.copies.whileEmpty(copyId, () =>
        this.eraseFolder(organizationId, copyId),
      );
    }
  }

  private eraseFolder(organizationId: string, copyId: string): Promise<void> {
    return this.blobs.deletePrefix(copyFolderOf({ organizationId, copyId }));
  }
}
