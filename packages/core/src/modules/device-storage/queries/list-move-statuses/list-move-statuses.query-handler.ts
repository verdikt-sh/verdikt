import { Injectable } from "@nestjs/common";
import { QueryHandler, type IQueryHandler } from "@nestjs/cqrs";
import { ListMoveStatusesQuery } from "@repo/core/modules/device-storage/queries/list-move-statuses/list-move-statuses.query";
import type { ListMoveStatusesResponseDto } from "@repo/core/modules/device-storage/queries/list-move-statuses/list-move-statuses.response.dto";
import { StorageMovesService } from "@repo/core/modules/device-storage/services/storage-moves/storage-moves.service";

@QueryHandler(ListMoveStatusesQuery)
@Injectable()
export class ListMoveStatusesQueryHandler implements IQueryHandler<ListMoveStatusesQuery> {
  public constructor(private readonly moves: StorageMovesService) {}

  public execute(): Promise<ListMoveStatusesResponseDto> {
    return this.moves.statuses();
  }
}
