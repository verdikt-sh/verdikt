import { Inject, Injectable } from "@nestjs/common";
import { type IQueryHandler, QueryHandler } from "@nestjs/cqrs";

import { AccountsService } from "~/accounts/accounts.service";
import {
  STORAGE_POLICY_REPOSITORY,
  type StoragePolicyRepositoryPort,
} from "~/storage/database/storage-policy.repository.port";
import {
  fullInDays,
  isLimited,
  percentOf,
} from "~/storage/domain/storage-alert/storage-alert";
import { startsAt } from "~/storage/domain/storage-policy";
import { GetStorageStatusQuery } from "~/storage/queries/get-storage-status/get-storage-status.query";
import type { GetStorageStatusResponseDto } from "~/storage/queries/get-storage-status/get-storage-status.response.dto";
import { StorageAlertService } from "~/storage/storage-alert.service";
import { StorageHoldService } from "~/storage/storage-hold.service";
import { StorageTotalService } from "~/storage/storage-total.service";

@QueryHandler(GetStorageStatusQuery)
@Injectable()
export class GetStorageStatusQueryHandler implements IQueryHandler<GetStorageStatusQuery> {
  public constructor(
    private readonly alerts: StorageAlertService,
    @Inject(STORAGE_POLICY_REPOSITORY)
    private readonly policies: Pick<StoragePolicyRepositoryPort, "all">,
    @Inject(StorageTotalService)
    private readonly total: Pick<StorageTotalService, "limit" | "bytesPast">,
    @Inject(StorageHoldService)
    private readonly hold: Pick<StorageHoldService, "heldUntil">,
    private readonly accounts: AccountsService,
  ) {}

  public async execute({
    props,
  }: GetStorageStatusQuery): Promise<GetStorageStatusResponseDto> {
    const [open, pending] = await Promise.all([
      this.alerts.open(),
      this.pendingDeletions(),
    ]);
    const since = open
      .map((alert) => alert.since)
      .reduce<Date | null>(
        (latest, at) => (latest === null || at > latest ? at : latest),
        null,
      );
    const status = {
      runningOut: open.length > 0,
      since,
      pending,
    };
    if (!props.detailed) {
      return { ...status, detail: null };
    }
    const measured = open.length === 0 ? [] : await this.alerts.measured();
    return {
      ...status,
      detail: open.flatMap((alert) =>
        measured
          .filter(isLimited)
          .filter(({ subject }) => subject === alert.subject)
          .map(({ subject, bytes, limit, perMonth, whenFull }) => ({
            subject,
            bytes,
            limit,
            percent: percentOf({ bytes, limit }),
            perMonth,
            fullInDays: fullInDays({ bytes, limit, perMonth }),
            since: alert.since,
            whenFull,
          })),
      ),
    };
  }

  private async pendingDeletions(): Promise<
    GetStorageStatusResponseDto["pending"]
  > {
    const [policies, limit, heldUntil] = await Promise.all([
      this.policies.all(this.accounts.organizationId()),
      this.total.limit(),
      this.hold.heldUntil(),
    ]);
    const kinds = policies.flatMap(({ kind, pending }) =>
      pending === null
        ? []
        : [
            {
              subject: kind,
              bytes: pending.bytes,
              effectiveAt: startsAt(pending, heldUntil),
            },
          ],
    );
    const total =
      limit.pending === null
        ? []
        : [
            {
              subject: "total" as const,
              bytes: await this.total.bytesPast(limit.pending.maxBytes),
              effectiveAt: startsAt(limit.pending, heldUntil),
            },
          ];
    return [...kinds, ...total].filter(({ bytes }) => bytes > 0);
  }
}
