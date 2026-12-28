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
  storedPerDay,
} from "~/storage/domain/storage-growth/storage-growth";
import { GetStorageQuery } from "~/storage/queries/get-storage/get-storage.query";
import type { GetStorageResponseDto } from "~/storage/queries/get-storage/get-storage.response.dto";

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
  ) {}

  public async execute({
    props,
  }: GetStorageQuery): Promise<GetStorageResponseDto> {
    const organizationId = this.accounts.organizationId();
    const now = this.clock.now();
    const days = DAYS_IN_PERIOD[props.period];
    const [policies, snapshots, disk] = await Promise.all([
      this.policies.all(organizationId),
      this.snapshots.since({
        organizationId,
        day: firstDayOf(now, Math.max(days, DAYS_IN_A_MONTH)),
      }),
      this.blobs.capacity(),
    ]);
    const stored = storedPerDay(snapshots);
    const start = firstDayOf(now, days);
    return {
      total: stored.at(-1)?.bytes ?? 0,
      disk,
      perMonth: bytesPerMonth(stored),
      curve: stored.filter(({ day }) => day >= start),
      kinds: policies.map(({ kind, ...policy }) => {
        const latest = snapshots.findLast((snapshot) => snapshot.kind === kind);
        const measured = {
          bytes: latest?.bytes ?? 0,
          limit: limitOf(policy),
        };
        return {
          kind,
          bytes: measured.bytes,
          count: latest?.count ?? 0,
          percent: isLimited(measured) ? percentOf(measured) : null,
          runningOut: runsOut(measured),
          policy,
        };
      }),
    };
  }
}
