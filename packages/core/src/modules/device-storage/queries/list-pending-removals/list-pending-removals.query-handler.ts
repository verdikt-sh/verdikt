import { Injectable } from "@nestjs/common";
import { QueryHandler, type IQueryHandler } from "@nestjs/cqrs";
import { ListPendingRemovalsQuery } from "@repo/core/modules/device-storage/queries/list-pending-removals/list-pending-removals.query";
import type { ListPendingRemovalsResponseDto } from "@repo/core/modules/device-storage/queries/list-pending-removals/list-pending-removals.response.dto";
import { StorageRemovalService } from "@repo/core/modules/device-storage/services/storage-removal/storage-removal.service";

@QueryHandler(ListPendingRemovalsQuery)
@Injectable()
export class ListPendingRemovalsQueryHandler implements IQueryHandler<ListPendingRemovalsQuery> {
  public constructor(private readonly removals: StorageRemovalService) {}

  public execute(): Promise<ListPendingRemovalsResponseDto> {
    return this.removals.pending();
  }
}
