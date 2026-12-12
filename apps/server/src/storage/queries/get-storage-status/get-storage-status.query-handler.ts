import { Injectable } from "@nestjs/common";
import { type IQueryHandler, QueryHandler } from "@nestjs/cqrs";

import {
  fullInDays,
  isLimited,
  percentOf,
} from "~/storage/domain/storage-alert/storage-alert";
import { GetStorageStatusQuery } from "~/storage/queries/get-storage-status/get-storage-status.query";
import type { GetStorageStatusResponseDto } from "~/storage/queries/get-storage-status/get-storage-status.response.dto";
import { StorageAlertService } from "~/storage/storage-alert.service";

@QueryHandler(GetStorageStatusQuery)
@Injectable()
export class GetStorageStatusQueryHandler implements IQueryHandler<GetStorageStatusQuery> {
  public constructor(private readonly alerts: StorageAlertService) {}

  public async execute({
    props,
  }: GetStorageStatusQuery): Promise<GetStorageStatusResponseDto> {
    const open = await this.alerts.open();
    const since = open
      .map((alert) => alert.since)
      .reduce<Date | null>(
        (latest, at) => (latest === null || at > latest ? at : latest),
        null,
      );
    const status = { runningOut: open.length > 0, since };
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
          .map(({ subject, bytes, limit, perMonth }) => ({
            subject,
            bytes,
            limit,
            percent: percentOf({ bytes, limit }),
            perMonth,
            fullInDays: fullInDays({ bytes, limit, perMonth }),
            since: alert.since,
          })),
      ),
    };
  }
}
