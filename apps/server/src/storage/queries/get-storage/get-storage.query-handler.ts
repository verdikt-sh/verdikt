import { Inject, Injectable } from "@nestjs/common";
import { type IQueryHandler, QueryHandler } from "@nestjs/cqrs";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import { DAYS_IN_PERIOD } from "@repo/server-contract/insights.contract";

import { AccountsService } from "~/accounts/accounts.service";
import { BlobStoreService } from "~/blob-store/blob-store.service";
import {
  STORAGE_POLICY_REPOSITORY,
  type StoragePolicyRepositoryPort,
} from "~/storage/database/storage-policy.repository.port";
import {
  STORAGE_SNAPSHOT_REPOSITORY,
  type StorageSnapshot,
  type StorageSnapshotRepositoryPort,
} from "~/storage/database/storage-snapshot.repository.port";
import {
  isLimited,
  limitOf,
  percentOf,
  runsOut,
} from "~/storage/domain/storage-alert/storage-alert";
import {
  bytesPerMonth,
  DAYS_IN_A_MONTH,
  firstDayOf,
  latestSizes,
  storedPerDay,
} from "~/storage/domain/storage-growth/storage-growth";
import {
  askedMaxBytes,
  type StorageLimit,
} from "~/storage/domain/storage-limit/storage-limit";
import {
  askedLimits,
  canStop,
  limitsOf,
  startsAt,
  type StoragePolicy,
} from "~/storage/domain/storage-policy";
import { FIXED_KINDS } from "~/storage/domain/stored-kind";
import { GetStorageQuery } from "~/storage/queries/get-storage/get-storage.query";
import type {
  GetStorageResponseDto,
  KindStorage,
  TotalLimit,
} from "~/storage/queries/get-storage/get-storage.response.dto";
import { StorageHoldService } from "~/storage/storage-hold.service";
import { StorageTotalService } from "~/storage/storage-total.service";

function percentOrNull(measured: {
  bytes: number;
  limit: number | null;
}): number | null {
  return isLimited(measured) ? percentOf(measured) : null;
}

interface ReadKind {
  policy: StoragePolicy;
  latest: StorageSnapshot | null;
  heldUntil: Date | null;
}

function toKindStorage({ policy, latest, heldUntil }: ReadKind): KindStorage {
  const { kind, pending } = policy;
  const limits = askedLimits(policy);
  const measured = { bytes: latest?.bytes ?? 0, limit: limitOf(limits) };
  return {
    kind,
    bytes: measured.bytes,
    count: latest?.count ?? 0,
    heldBytes: latest?.heldBytes ?? null,
    canStop: canStop(kind),
    percent: percentOrNull(measured),
    runningOut: runsOut(measured),
    policy: { ...limits, revision: policy.revision },
    pending:
      pending === null
        ? null
        : {
            effectiveAt: startsAt(pending, heldUntil),
            bytes: pending.bytes,
            count: pending.count,
            replaces: limitsOf(policy),
          },
  };
}

interface ReadTotal {
  limit: StorageLimit;
  bytes: number;
  leavingBytes: number;
  heldUntil: Date | null;
}

function toTotalLimit({
  limit,
  bytes,
  leavingBytes,
  heldUntil,
}: ReadTotal): TotalLimit {
  const { pending, revision } = limit;
  const measured = { bytes, limit: askedMaxBytes(limit) };
  return {
    maxBytes: measured.limit,
    percent: percentOrNull(measured),
    runningOut: runsOut(measured),
    revision,
    pending:
      pending === null
        ? null
        : {
            effectiveAt: startsAt(pending, heldUntil),
            bytes: leavingBytes,
            replaces: limit.maxBytes,
          },
  };
}

@QueryHandler(GetStorageQuery)
@Injectable()
export class GetStorageQueryHandler implements IQueryHandler<GetStorageQuery> {
  public constructor(
    private readonly clock: ClockService,
    private readonly accounts: AccountsService,
    @Inject(STORAGE_POLICY_REPOSITORY)
    private readonly policies: StoragePolicyRepositoryPort,
    @Inject(STORAGE_SNAPSHOT_REPOSITORY)
    private readonly snapshots: StorageSnapshotRepositoryPort,
    private readonly blobs: BlobStoreService,
    @Inject(StorageTotalService)
    private readonly total: Pick<StorageTotalService, "limit" | "bytesPast">,
    @Inject(StorageHoldService)
    private readonly hold: Pick<StorageHoldService, "heldUntil">,
  ) {}

  public async execute({
    props,
  }: GetStorageQuery): Promise<GetStorageResponseDto> {
    const organizationId = this.accounts.organizationId();
    const now = this.clock.now();
    const days = DAYS_IN_PERIOD[props.period];
    const [policies, snapshots, disk, limit, heldUntil] = await Promise.all([
      this.policies.all(organizationId),
      this.snapshots.since({
        organizationId,
        day: firstDayOf(now, Math.max(days, DAYS_IN_A_MONTH)),
      }),
      this.blobs.capacity(),
      this.total.limit(),
      this.hold.heldUntil(),
    ]);
    const { total, of: latestOf } = latestSizes(snapshots, now);
    const stored = storedPerDay(snapshots);
    const start = firstDayOf(now, days);
    const leavingBytes =
      limit.pending === null
        ? 0
        : await this.total.bytesPast(limit.pending.maxBytes);
    return {
      total,
      disk,
      perMonth: bytesPerMonth(stored),
      curve: stored.filter(({ day }) => day >= start),
      kinds: policies.map((policy) =>
        toKindStorage({ policy, latest: latestOf(policy.kind), heldUntil }),
      ),
      fixedKinds: FIXED_KINDS.map((kind) => ({
        kind,
        bytes: latestOf(kind)?.bytes ?? 0,
        count: latestOf(kind)?.count ?? 0,
      })),
      limit: toTotalLimit({ limit, bytes: total, leavingBytes, heldUntil }),
      heldUntil,
    };
  }
}
