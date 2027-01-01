import { Injectable } from "@nestjs/common";
import { QueryHandler, type IQueryHandler } from "@nestjs/cqrs";
import { ListStoredItemsQuery } from "@repo/core/modules/device-storage/queries/list-stored-items/list-stored-items.query";
import type { ListStoredItemsResponseDto } from "@repo/core/modules/device-storage/queries/list-stored-items/list-stored-items.response.dto";
import { StoredItemsService } from "@repo/core/modules/device-storage/services/stored-items/stored-items.service";

@QueryHandler(ListStoredItemsQuery)
@Injectable()
export class ListStoredItemsQueryHandler implements IQueryHandler<ListStoredItemsQuery> {
  public constructor(private readonly items: StoredItemsService) {}

  public execute({
    props,
  }: ListStoredItemsQuery): Promise<ListStoredItemsResponseDto> {
    return this.items.page(props);
  }
}
