import { Inject, Injectable } from "@nestjs/common";
import { EventBus } from "@nestjs/cqrs";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import { CoreConfigService } from "@repo/core/modules/config/config.service";

import { AccountsService } from "~/accounts/accounts.service";
import { type BlobStoreCapacity } from "~/blob-store/adapters/blob-store/blob-store.port";
import { BlobStoreService } from "~/blob-store/blob-store.service";
import { MissingTableException } from "~/libs/database/missing-table.exception";
import {
  STORAGE_POLICY_REPOSITORY,
  type StoragePolicyRepositoryPort,
} from "~/storage/database/storage-policy.repository.port";
import {
  STORAGE_SNAPSHOT_REPOSITORY,
  type StorageSnapshotRepositoryPort,
} from "~/storage/database/storage-snapshot.repository.port";
import type { PruneGrant } from "~/storage/domain/row-prune";
import { StorageChangedEvent } from "~/storage/domain/storage-changed.event";
import type { StorageFull } from "~/storage/domain/storage-full/storage-full";
import {
  DAYS_IN_A_MONTH,
  firstDayOf,
  latestSizes,
} from "~/storage/domain/storage-growth/storage-growth";
import {
  deletedPast,
  firstPolicy,
  limitsInForce,
  type StoragePolicy,
} from "~/storage/domain/storage-policy";
import type {
  FixedKind,
  Leftovers,
  StoredKind,
  StoredKindName,
} from "~/storage/domain/stored-kind";
import type { StoredTasks } from "~/storage/domain/stored-task";
import { StorageHoldService } from "~/storage/storage-hold.service";
import { StorageTickService } from "~/storage/storage-tick.service";
import { StorageTotalService } from "~/storage/storage-total.service";
import { StoredKindsService } from "~/storage/stored-kinds.service";
import { StoredTasksService } from "~/storage/stored-tasks.service";

export { STORAGE_PRUNED } from "~/storage/domain/stored-kind";
export { LONGEST_PRUNE_MS } from "~/storage/domain/row-prune";
export type {
  OnDeleted,
  PruneGrant,
  PruneLimits,
  RowDeletion,
  RowPrune,
} from "~/storage/domain/row-prune";
export type {
  MeasuredSize,
  StoredKindName,
  StoredShare,
  StoredSize,
} from "~/storage/domain/stored-kind";
export type { StorageFull } from "~/storage/domain/storage-full/storage-full";
export type { StoredTask } from "~/storage/domain/stored-task";

export interface PolicyInForce {
  keep: boolean;
  maxBytes: number | null;
  confirmed: boolean;
  grant: PruneGrant | null;
}

export interface StoredToday {
  bytes: number;
  disk: BlobStoreCapacity | null;
}

export interface SeenByApp {
  wentBack: boolean;
}

@Injectable()
export class StorageService {
  public constructor(
    private readonly kinds: StoredKindsService,
    private readonly tick: StorageTickService,
    @Inject(STORAGE_POLICY_REPOSITORY)
    private readonly policies: StoragePolicyRepositoryPort,
    @Inject(STORAGE_SNAPSHOT_REPOSITORY)
    private readonly snapshots: StorageSnapshotRepositoryPort,
    private readonly accounts: AccountsService,
    private readonly config: CoreConfigService,
    private readonly clock: ClockService,
    private readonly blobs: BlobStoreService,
    private readonly hold: StorageHoldService,
    private readonly total: StorageTotalService,
    private readonly tasks: StoredTasksService,
    private readonly events: EventBus,
  ) {}

  public register(kind: StoredKind): void {
    this.kinds.register(kind);
  }

  public registerFixed(kind: FixedKind): void {
    this.kinds.registerFixed(kind);
  }

  public registerLeftovers(leftovers: Leftovers): void {
    this.kinds.registerLeftovers(leftovers);
  }

  public registerTasks(tasks: StoredTasks): void {
    this.tasks.register(tasks);
  }

  public start(): Promise<void> {
    return this.tick.start();
  }

  public async notePull({ wentBack }: SeenByApp): Promise<void> {
    const isHoldOpened = wentBack && (await this.hold.noteRestore());
    this.hold.noteApp();
    if (isHoldOpened) {
      this.events.publish(
        new StorageChangedEvent(this.accounts.organizationId()),
      );
    }
  }

  public full(): Promise<StorageFull> {
    return this.total.full();
  }

  public async policyOf(kind: StoredKindName): Promise<PolicyInForce> {
    const stored = await this.storedPolicy(kind);
    const policy = stored ?? this.firstPolicyOf(kind);
    const maxBytes = deletedPast(limitsInForce(policy));
    const isHeld = maxBytes !== null && (await this.hold.isHeld());
    return {
      keep: await this.keepsUnder(policy),
      maxBytes: isHeld ? null : maxBytes,
      confirmed: policy.confirmed,
      grant:
        stored === null
          ? null
          : {
              organizationId: this.accounts.organizationId(),
              kind,
              policyRevision: stored.revision,
              limitRevision: null,
            },
    };
  }

  public async keeps(kind: StoredKindName): Promise<boolean> {
    return this.keepsUnder(
      (await this.storedPolicy(kind)) ?? this.firstPolicyOf(kind),
    );
  }

  public async stored(): Promise<StoredToday | null> {
    const now = this.clock.now();
    const [snapshots, disk] = await Promise.all([
      this.snapshots.since({
        organizationId: this.accounts.organizationId(),
        day: firstDayOf(now, DAYS_IN_A_MONTH),
      }),
      this.blobs.capacity(),
    ]);
    const { isMeasured, total } = latestSizes(snapshots, now);
    return isMeasured ? { bytes: total, disk } : null;
  }

  private async keepsUnder(policy: StoragePolicy): Promise<boolean> {
    return (
      limitsInForce(policy).keep ||
      (policy.confirmed && (await this.hold.isHeld()))
    );
  }

  private firstPolicyOf(kind: StoredKindName): StoragePolicy {
    return firstPolicy(kind, this.config.getConversationsMaxBytes());
  }

  private async storedPolicy(
    kind: StoredKindName,
  ): Promise<StoragePolicy | null> {
    try {
      const organizationId = await this.accounts.findOrganizationId();
      return organizationId === null
        ? null
        : await this.policies.find(organizationId, kind);
    } catch (error) {
      if (error instanceof MissingTableException) {
        return null;
      }
      throw error;
    }
  }
}
