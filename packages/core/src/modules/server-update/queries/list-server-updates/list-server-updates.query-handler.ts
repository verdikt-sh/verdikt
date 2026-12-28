import { Injectable } from "@nestjs/common";
import { type IQueryHandler, QueryHandler } from "@nestjs/cqrs";
import { ListServerUpdatesQuery } from "@repo/core/modules/server-update/queries/list-server-updates/list-server-updates.query";
import type { ListServerUpdatesResponseDto } from "@repo/core/modules/server-update/queries/list-server-updates/list-server-updates.response.dto";
import { ServerUpdateService } from "@repo/core/modules/server-update/server-update.service";

@QueryHandler(ListServerUpdatesQuery)
@Injectable()
export class ListServerUpdatesQueryHandler implements IQueryHandler<ListServerUpdatesQuery> {
  public constructor(private readonly updates: ServerUpdateService) {}

  public execute(
    _query: ListServerUpdatesQuery,
  ): Promise<ListServerUpdatesResponseDto> {
    return this.updates.list();
  }
}
