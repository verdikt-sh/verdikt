import { Injectable } from "@nestjs/common";
import { type IQueryHandler, QueryHandler } from "@nestjs/cqrs";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import {
  DAYS_IN_PERIOD,
  FRICTIONS_SHOWN,
} from "@repo/server-contract/insights.contract";

import { AccountsService } from "~/accounts/accounts.service";
import { FrictionsService } from "~/frictions/frictions.service";
import { periodStart } from "~/insights/domain/period/period-start";
import { toInsightFrictions } from "~/insights/mappers/insight-friction.mapper";
import { ListInsightFrictionsQuery } from "~/insights/queries/list-insight-frictions/list-insight-frictions.query";
import type { ListInsightFrictionsResponseDto } from "~/insights/queries/list-insight-frictions/list-insight-frictions.response.dto";
import { SyncService } from "~/sync/sync.service";

@QueryHandler(ListInsightFrictionsQuery)
@Injectable()
export class ListInsightFrictionsQueryHandler implements IQueryHandler<ListInsightFrictionsQuery> {
  public constructor(
    private readonly clock: ClockService,
    private readonly accounts: AccountsService,
    private readonly frictions: FrictionsService,
    private readonly sync: SyncService,
  ) {}

  public async execute({
    props,
  }: ListInsightFrictionsQuery): Promise<ListInsightFrictionsResponseDto> {
    const [{ total, latest }, members] = await Promise.all([
      this.frictions.find({
        since: periodStart({
          days: DAYS_IN_PERIOD[props.period],
          now: this.clock.now(),
        }),
        until: null,
        repoName: props.repo,
        memberId: props.member,
        search: props.search.trim(),
        limit: FRICTIONS_SHOWN,
      }),
      this.accounts.directory(),
    ]);
    const tasks = await this.sync.sharedTasks([
      ...new Set(latest.map((friction) => friction.taskId)),
    ]);
    return { total, rows: toInsightFrictions(latest, { tasks, members }) };
  }
}
