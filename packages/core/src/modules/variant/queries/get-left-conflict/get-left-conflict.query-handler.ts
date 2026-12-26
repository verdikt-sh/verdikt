import { Injectable } from "@nestjs/common";
import { type IQueryHandler, QueryHandler } from "@nestjs/cqrs";
import { GetLeftConflictQuery } from "@repo/core/modules/variant/queries/get-left-conflict/get-left-conflict.query";
import type { GetLeftConflictResponseDto } from "@repo/core/modules/variant/queries/get-left-conflict/get-left-conflict.response.dto";
import { LeftConflictService } from "@repo/core/modules/variant/services/left-conflict/left-conflict.service";

@QueryHandler(GetLeftConflictQuery)
@Injectable()
export class GetLeftConflictQueryHandler implements IQueryHandler<GetLeftConflictQuery> {
  public constructor(private readonly conflicts: LeftConflictService) {}

  public execute({
    props,
  }: GetLeftConflictQuery): Promise<GetLeftConflictResponseDto | null> {
    return this.conflicts.of(props.taskId);
  }
}
