import { Injectable } from "@nestjs/common";
import { type IQueryHandler, QueryHandler } from "@nestjs/cqrs";

import { AccountsService } from "~/accounts/accounts.service";
import { FrictionsService } from "~/frictions/frictions.service";
import { ListInsightFiltersQuery } from "~/insights/queries/list-insight-filters/list-insight-filters.query";
import type { ListInsightFiltersResponseDto } from "~/insights/queries/list-insight-filters/list-insight-filters.response.dto";
import { SyncService } from "~/sync/sync.service";

@QueryHandler(ListInsightFiltersQuery)
@Injectable()
export class ListInsightFiltersQueryHandler implements IQueryHandler<ListInsightFiltersQuery> {
  public constructor(
    private readonly accounts: AccountsService,
    private readonly frictions: FrictionsService,
    private readonly sync: SyncService,
  ) {}

  public async execute(): Promise<ListInsightFiltersResponseDto> {
    const [members, taskRepos, frictionRepos] = await Promise.all([
      this.accounts.directory(),
      this.sync.sharedRepoNames(),
      this.frictions.repoNames(),
    ]);
    return {
      members: members.map(({ id, name }) => ({ id, name })),
      repos: [...new Set([...taskRepos, ...frictionRepos])].toSorted(),
    };
  }
}
