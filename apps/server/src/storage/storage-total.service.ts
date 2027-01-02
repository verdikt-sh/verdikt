import { Inject, Injectable } from "@nestjs/common";
import { ClockService } from "@repo/core/modules/clock/clock.service";

import { AccountsService } from "~/accounts/accounts.service";
import {
  STORAGE_LIMIT_REPOSITORY,
  type StorageLimitRepositoryPort,
} from "~/storage/database/storage-limit.repository.port";
import {
  STORAGE_POLICY_REPOSITORY,
  type StoragePolicyRepositoryPort,
} from "~/storage/database/storage-policy.repository.port";
import {
  STORAGE_SNAPSHOT_REPOSITORY,
  type StorageSnapshotRepositoryPort,
} from "~/storage/database/storage-snapshot.repository.port";
import {
  fullKinds,
  type StorageFull,
} from "~/storage/domain/storage-full/storage-full";
import {
  DAYS_IN_A_MONTH,
  firstDayOf,
  latestSizes,
} from "~/storage/domain/storage-growth/storage-growth";
import {
  bytesToFree,
  isDeletionInVain,
  type KindRoom,
  leastRooms,
  roomToMake,
  type StorageLimit,
  type StoredTotal,
  takesMore,
} from "~/storage/domain/storage-limit/storage-limit";
import {
  limitsInForce,
  limitsOf,
  type StorageLimits,
  type StoragePolicy,
} from "~/storage/domain/storage-policy";
import type {
  MeasuredKindName,
  StoredKindName,
} from "~/storage/domain/stored-kind";
import { StorageHoldService } from "~/storage/storage-hold.service";
import { StoragePruningService } from "~/storage/storage-pruning.service";

interface PolicySizes {
  policies: StoragePolicy[];
  total: number;
  bytesOf: (kind: MeasuredKindName) => number;
}

interface RoomToMake extends PolicySizes {
  maxBytes: number;
}

export interface AskedKindLimits {
  kind: StoredKindName;
  limits: StorageLimits;
}

@Injectable()
export class StorageTotalService {
  public constructor(
    @Inject(STORAGE_LIMIT_REPOSITORY)
    private readonly limits: StorageLimitRepositoryPort,
    @Inject(STORAGE_POLICY_REPOSITORY)
    private readonly policies: Pick<StoragePolicyRepositoryPort, "all">,
    @Inject(STORAGE_SNAPSHOT_REPOSITORY)
    private readonly snapshots: Pick<StorageSnapshotRepositoryPort, "since">,
    @Inject(StoragePruningService)
    private readonly pruning: Pick<StoragePruningService, "pruneUnder">,
    @Inject(StorageHoldService)
    private readonly hold: Pick<StorageHoldService, "isHeld">,
    private readonly accounts: AccountsService,
    private readonly clock: ClockService,
  ) {}

  public limit(): Promise<StorageLimit> {
    return this.limits.find(this.accounts.organizationId());
  }

  public async bytesPast(maxBytes: number): Promise<number> {
    return bytesToFree({ ...(await this.stored()), maxBytes });
  }

  public async stored(): Promise<StoredTotal> {
    return this.storedOf(await this.latest());
  }

  public async takesFromOthers({
    kind,
    limits,
  }: AskedKindLimits): Promise<boolean> {
    const [{ maxBytes }, sizes] = await Promise.all([
      this.limit(),
      this.latest(),
    ]);
    if (maxBytes === null) {
      return false;
    }
    const asked = sizes.policies.map((policy) =>
      policy.kind === kind ? { ...policy, ...limits, pending: null } : policy,
    );
    return takesMore(
      this.roomsOf({ ...sizes, policies: asked, maxBytes }),
      this.roomsOf({ ...sizes, maxBytes }),
    );
  }

  public async makeRoom(): Promise<boolean> {
    if (await this.hold.isHeld()) {
      return false;
    }
    const isApplied = await this.limits.applyDue(
      this.accounts.organizationId(),
      this.clock.now(),
    );
    const { maxBytes, revision } = await this.limit();
    if (maxBytes === null) {
      return isApplied;
    }
    const sizes = await this.latest();
    const rooms = this.roomsOf({ ...sizes, maxBytes });
    for (const { kind, bytes } of rooms) {
      const policy = sizes.policies.find((one) => one.kind === kind);
      if (policy !== undefined) {
        await this.pruning.pruneUnder({
          kind,
          maxBytes: sizes.bytesOf(kind) - bytes,
          policyRevision: policy.revision,
          limitRevision: revision,
        });
      }
    }
    return isApplied || rooms.length > 0;
  }

  public async full(): Promise<StorageFull> {
    const [{ maxBytes }, sizes] = await Promise.all([
      this.limit(),
      this.latest(),
    ]);
    return {
      isEverything: isDeletionInVain({ ...this.storedOf(sizes), maxBytes }),
      kinds: fullKinds({ ...sizes, maxTotal: maxBytes }),
    };
  }

  private roomsOf({ maxBytes, ...sizes }: RoomToMake): KindRoom[] {
    return leastRooms(
      roomToMake({ ...this.storedOf(sizes), maxBytes }),
      roomToMake({ ...this.storedOf(sizes, limitsOf), maxBytes }),
    );
  }

  private storedOf(
    { policies, total, bytesOf }: PolicySizes,
    limitsNow: (policy: StoragePolicy) => StorageLimits = limitsInForce,
  ): StoredTotal {
    return {
      total,
      deletable: policies
        .filter((policy) => limitsNow(policy).whenFull === "delete")
        .map(({ kind }) => ({ kind, bytes: bytesOf(kind) })),
    };
  }

  private async latest(): Promise<PolicySizes> {
    const organizationId = this.accounts.organizationId();
    const now = this.clock.now();
    const [policies, snapshots] = await Promise.all([
      this.policies.all(organizationId),
      this.snapshots.since({
        organizationId,
        day: firstDayOf(now, DAYS_IN_A_MONTH),
      }),
    ]);
    const { total, of } = latestSizes(snapshots, now);
    return { policies, total, bytesOf: (kind) => of(kind)?.bytes ?? 0 };
  }
}
