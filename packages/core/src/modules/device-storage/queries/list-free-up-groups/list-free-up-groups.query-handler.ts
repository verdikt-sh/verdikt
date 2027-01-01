import { Injectable } from "@nestjs/common";
import { QueryHandler, type IQueryHandler } from "@nestjs/cqrs";
import { ListFreeUpGroupsQuery } from "@repo/core/modules/device-storage/queries/list-free-up-groups/list-free-up-groups.query";
import type { ListFreeUpGroupsResponseDto } from "@repo/core/modules/device-storage/queries/list-free-up-groups/list-free-up-groups.response.dto";
import { StorageRemovalService } from "@repo/core/modules/device-storage/services/storage-removal/storage-removal.service";

@QueryHandler(ListFreeUpGroupsQuery)
@Injectable()
export class ListFreeUpGroupsQueryHandler implements IQueryHandler<ListFreeUpGroupsQuery> {
  public constructor(private readonly removals: StorageRemovalService) {}

  public execute(): Promise<ListFreeUpGroupsResponseDto> {
    return this.removals.freeUpGroups();
  }
}
