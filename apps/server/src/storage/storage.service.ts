import { Injectable } from "@nestjs/common";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import { CoreConfigService } from "@repo/core/modules/config/config.service";

import { AccountsService } from "~/accounts/accounts.service";
import { type BlobStoreCapacity } from "~/blob-store/adapters/blob-store/blob-store.port";
import { BlobStoreService } from "~/blob-store/blob-store.service";
import { isMissingTable } from "~/libs/postgres/missing-table";
import { StoragePolicyRepository } from "~/storage/database/storage-policy.repository";
import { StorageSnapshotRepository } from "~/storage/database/storage-snapshot.repository";
import {
  DAYS_IN_A_MONTH,
  firstDayOf,
  storedPerDay,
} from "~/storage/domain/storage-growth/storage-growth";
import {
  firstPolicy,
  type StoragePolicy,
} from "~/storage/domain/storage-policy";
import type { StoredKind, StoredKindName } from "~/storage/domain/stored-kind";
import { StorageTickService } from "~/storage/storage-tick.service";
import { StoredKindsService } from "~/storage/stored-kinds.service";

export {
  deleteLeavingRows,
  leaving,
  type RowPrune,
  sizeOfLeavingRows,
  sizeOfStoredRows,
} from "~/storage/database/leaving-rows.repository";
export type {
  StorageLimits,
  StoragePolicy,
} from "~/storage/domain/storage-policy";
export type { StoredSize } from "~/storage/domain/stored-kind";

export interface StoredToday {
  bytes: number;
  disk: BlobStoreCapacity | null;
}

@Injectable()
export class StorageService {
  public constructor(
    private readonly kinds: StoredKindsService,
    private readonly tick: StorageTickService,
    private readonly policies: StoragePolicyRepository,
    private readonly snapshots: StorageSnapshotRepository,
    private readonly accounts: AccountsService,
    private readonly config: CoreConfigService,
    private readonly clock: ClockService,
    private readonly blobs: BlobStoreService,
  ) {}

  public register(kind: StoredKind): void {
    this.kinds.register(kind);
  }

  public start(): Promise<void> {
    return this.tick.start();
  }

  public async policyOf(kind: StoredKindName): Promise<StoragePolicy> {
    const policy = await this.storedPolicy(kind);
    return policy ?? firstPolicy(kind, this.config.getConversationsMaxBytes());
  }

  public async keeps(kind: StoredKindName): Promise<boolean> {
    const { keep } = await this.policyOf(kind);
    return keep;
  }

  public async stored(): Promise<StoredToday | null> {
    const [snapshots, disk] = await Promise.all([
      this.snapshots.since({
        organizationId: this.accounts.organizationId(),
        day: firstDayOf(this.clock.now(), DAYS_IN_A_MONTH),
      }),
      this.blobs.capacity(),
    ]);
    const latest = storedPerDay(snapshots).at(-1);
    return latest === undefined ? null : { bytes: latest.bytes, disk };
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
      if (isMissingTable(error)) {
        return null;
      }
      throw error;
    }
  }
}
