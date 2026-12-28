import { Injectable } from "@nestjs/common";
import { type IQueryHandler, QueryHandler } from "@nestjs/cqrs";
import { GetUnsentTextQuery } from "@repo/core/modules/sync/queries/get-unsent-text/get-unsent-text.query";
import { SyncUnsentListService } from "@repo/core/modules/sync/services/sync-unsent-list/sync-unsent-list.service";

@QueryHandler(GetUnsentTextQuery)
@Injectable()
export class GetUnsentTextQueryHandler implements IQueryHandler<GetUnsentTextQuery> {
  public constructor(private readonly unsent: SyncUnsentListService) {}

  public execute({ props }: GetUnsentTextQuery): Promise<string | null> {
    return this.unsent.textOf(props);
  }
}
