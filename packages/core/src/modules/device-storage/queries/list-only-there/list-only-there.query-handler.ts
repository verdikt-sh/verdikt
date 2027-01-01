import { Injectable } from "@nestjs/common";
import { QueryHandler, type IQueryHandler } from "@nestjs/cqrs";
import { ListOnlyThereQuery } from "@repo/core/modules/device-storage/queries/list-only-there/list-only-there.query";
import type { ListOnlyThereResponseDto } from "@repo/core/modules/device-storage/queries/list-only-there/list-only-there.response.dto";
import { StorageMovesService } from "@repo/core/modules/device-storage/services/storage-moves/storage-moves.service";

@QueryHandler(ListOnlyThereQuery)
@Injectable()
export class ListOnlyThereQueryHandler implements IQueryHandler<ListOnlyThereQuery> {
  public constructor(private readonly moves: StorageMovesService) {}

  public execute({
    orgId,
    taskId,
  }: ListOnlyThereQuery): Promise<ListOnlyThereResponseDto> {
    return this.moves.onlyThere({ orgId, taskId });
  }
}
