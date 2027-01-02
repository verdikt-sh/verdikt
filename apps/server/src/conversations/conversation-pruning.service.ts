import { Inject, Injectable } from "@nestjs/common";
import { inBatches } from "@repo/core/libs/async/in-batches";
import { ClockService } from "@repo/core/modules/clock/clock.service";

import { AccountsService } from "~/accounts/accounts.service";
import { BlobStoreService } from "~/blob-store/blob-store.service";
import {
  CONVERSATION_PRUNING_REPOSITORY,
  type ConversationPrune,
  type TrimmedCopy,
  type ConversationPruningRepositoryPort,
} from "~/conversations/database/conversation-pruning.repository.port";
import {
  chunkKeyOf,
  copyFolderOf,
} from "~/conversations/domain/conversation-copy/chunk-key";
import { sizeOf } from "~/conversations/domain/conversation-copy/trimmed-chunk";
import {
  LONGEST_PRUNE_MS,
  type MeasuredSize,
  type OnDeleted,
  type PruneGrant,
  type PruneLimits,
} from "~/storage/storage.service";

const ERASED_AT_ONCE = 4;

const UNFINISHED_KEPT_MS = 7 * 86_400_000;

const COPIES_PER_TRIM = 100;

export interface RoomToFree {
  downTo: number;
  newestCopyId: string;
  budget: number | null;
  grant: PruneGrant | null;
  signal: AbortSignal | null;
}

export interface FreedRoom {
  bytes: number;
  count: number;
  failures: unknown[];
}

interface Trimming {
  prune: ConversationPrune;
  budget: number | null;
  signal: AbortSignal;
}

export interface MemberTask {
  memberId: string;
  taskId: string;
}

interface Deletions {
  organizationId: string;
  copyIds: readonly string[];
  signal: AbortSignal | null;
}

interface EmptiedCopy {
  organizationId: string;
  copyId: string;
  at: Date;
}

interface Erasures<Item> {
  atOnce: number;
  signal: AbortSignal | null;
  erase: (item: Item) => Promise<unknown>;
}

async function failuresOf<Item>(
  items: readonly Item[],
  { atOnce, signal, erase }: Erasures<Item>,
): Promise<unknown[]> {
  const failures = await inBatches(items, {
    size: atOnce,
    signal: signal ?? undefined,
    map: async (item) => {
      try {
        await erase(item);
        return [];
      } catch (error) {
        return [error];
      }
    },
  });
  return failures.flat();
}

function throwIfAny(errors: readonly unknown[]): void {
  if (errors.length > 0) {
    throw new AggregateError(
      errors,
      "blobs of conversation copies could not be erased",
    );
  }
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

  public preview(limits: PruneLimits): Promise<MeasuredSize> {
    return this.copies.findLeaving(this.pruneOf(limits));
  }

  public async prune(
    limits: PruneLimits,
    onDeleted: OnDeleted = () => undefined,
  ): Promise<void> {
    const prune = this.pruneOf(limits);
    const signal = AbortSignal.timeout(LONGEST_PRUNE_MS);
    const { bytes, count, failures } = await this.trimLeaving({
      prune,
      budget: null,
      signal,
    });
    onDeleted({ bytes, count });
    throwIfAny(failures);
    await this.sweep(prune, signal);
  }

  public countBytes(): Promise<number> {
    return this.copies.countBytes(this.accounts.organizationId());
  }

  public freeRoom({
    downTo,
    newestCopyId,
    budget,
    grant,
    signal,
  }: RoomToFree): Promise<FreedRoom> {
    return this.trimLeaving({
      prune: this.pruneOf(
        {
          keep: true,
          maxAgeDays: null,
          maxBytes: downTo,
          archivedBefore: null,
          grant,
        },
        newestCopyId,
      ),
      budget,
      signal: AbortSignal.any([
        AbortSignal.timeout(LONGEST_PRUNE_MS),
        ...(signal === null ? [] : [signal]),
      ]),
    });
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
    throwIfAny(
      await this.failedDeletions({ organizationId, copyIds, signal: null }),
    );
  }

  private failedDeletions({
    organizationId,
    copyIds,
    signal,
  }: Deletions): Promise<unknown[]> {
    return failuresOf(copyIds, {
      atOnce: 1,
      signal,
      erase: (copyId) =>
        this.copies.deleteCopy(copyId, () =>
          this.eraseFolder(organizationId, copyId),
        ),
    });
  }

  private pruneOf(
    limits: PruneLimits,
    newestCopyId: string | null = null,
  ): ConversationPrune {
    return {
      organizationId: this.accounts.organizationId(),
      limits,
      now: this.clock.now(),
      newestCopyId,
    };
  }

  private async trimLeaving({
    prune,
    budget,
    signal,
  }: Trimming): Promise<FreedRoom> {
    const failures: unknown[] = [];
    let freed = 0;
    let count = 0;
    try {
      const leaving = await this.copies.listLeaving(prune);
      for (let start = 0; start < leaving.length; start += COPIES_PER_TRIM) {
        if (signal.aborted || (budget !== null && freed >= budget)) {
          break;
        }
        const trimmed = await this.copies.trim({
          copies: leaving.slice(start, start + COPIES_PER_TRIM),
          prune,
          budget: budget === null ? null : budget - freed,
        });
        freed += sizeOf(trimmed.flatMap(({ chunks }) => chunks));
        count += trimmed.length;
        failures.push(...(await this.failedErasures(prune, trimmed)));
      }
    } catch (error) {
      failures.push(error);
    }
    return { bytes: freed, count, failures };
  }

  private failedErasures(
    { organizationId, now }: ConversationPrune,
    trimmed: readonly TrimmedCopy[],
  ): Promise<unknown[]> {
    return failuresOf(trimmed, {
      atOnce: ERASED_AT_ONCE,
      signal: null,
      erase: async ({ copyId, chunks, isEmptied }) => {
        const isErased =
          isEmptied &&
          (await this.eraseEmptied({ organizationId, copyId, at: now }));
        if (isErased) {
          return;
        }
        for (const { seq, hash } of chunks) {
          await this.blobs.delete(
            chunkKeyOf({ organizationId, copyId, seq, hash }),
          );
        }
      },
    });
  }

  private eraseEmptied({
    organizationId,
    copyId,
    at,
  }: EmptiedCopy): Promise<boolean> {
    return this.copies.eraseEmptied({
      copyId,
      at,
      erase: () => this.eraseFolder(organizationId, copyId),
    });
  }

  private async sweep(
    { organizationId, limits }: ConversationPrune,
    signal: AbortSignal,
  ): Promise<void> {
    const at = this.clock.now();
    await this.copies.askDeletionOfUnfinished({
      organizationId,
      idleSince: new Date(at.getTime() - UNFINISHED_KEPT_MS),
      at,
      grant: limits.grant,
    });
    throwIfAny([
      ...(await this.failedDeletions({
        organizationId,
        copyIds: await this.copies.listBeingDeleted(organizationId),
        signal,
      })),
      ...(await failuresOf(await this.copies.listEmptied(organizationId), {
        atOnce: ERASED_AT_ONCE,
        signal,
        erase: (copyId) => this.eraseEmptied({ organizationId, copyId, at }),
      })),
    ]);
  }

  private eraseFolder(organizationId: string, copyId: string): Promise<void> {
    return this.blobs.deletePrefix(copyFolderOf({ organizationId, copyId }));
  }
}
