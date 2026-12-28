import { Inject, Injectable } from "@nestjs/common";
import { type IQueryHandler, QueryHandler } from "@nestjs/cqrs";
import { ListUnsentQuery } from "@repo/core/modules/sync/queries/list-unsent/list-unsent.query";
import type { UnsentItemResponseDto } from "@repo/core/modules/sync/queries/list-unsent/list-unsent.response.dto";
import {
  UNSENT_LIST,
  type UnsentListPort,
} from "@repo/core/modules/sync/services/sync-unsent-list/unsent-list.port";

@QueryHandler(ListUnsentQuery)
@Injectable()
export class ListUnsentQueryHandler implements IQueryHandler<ListUnsentQuery> {
  public constructor(
    @Inject(UNSENT_LIST) private readonly unsent: UnsentListPort,
  ) {}

  public execute({
    props: { orgId },
  }: ListUnsentQuery): Promise<UnsentItemResponseDto[]> {
    return this.unsent.list(orgId);
  }
}
