import { Inject, Injectable } from "@nestjs/common";
import { type IQueryHandler, QueryHandler } from "@nestjs/cqrs";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import { DAYS_IN_PERIOD } from "@repo/server-contract/insights.contract";

import { AccountsService } from "~/accounts/accounts.service";
import {
  BLOB_STORE_PORT,
  type BlobStorePort,
} from "~/documents/adapters/blob-store/blob-store.port";
import { StoragePolicyRepository } from "~/storage/database/storage-policy.repository";
import { StorageSnapshotRepository } from "~/storage/database/storage-snapshot.repository";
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
    private readonly policies: StoragePolicyRepository,
    private readonly snapshots: StorageSnapshotRepository,
    @Inject(BLOB_STORE_PORT) private readonly blobs: BlobStorePort,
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
