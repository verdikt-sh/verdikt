import { Injectable } from "@nestjs/common";
import { type IQueryHandler, QueryHandler } from "@nestjs/cqrs";
import { ListRunCodesQuery } from "@repo/core/modules/flow/queries/list-run-codes/list-run-codes.query";
import type { ListRunCodesResponseDto } from "@repo/core/modules/flow/queries/list-run-codes/list-run-codes.response.dto";
import { FlowRunCodeReadService } from "@repo/core/modules/flow/services/flow-run-code-read/flow-run-code-read.service";

@QueryHandler(ListRunCodesQuery)
@Injectable()
export class ListRunCodesQueryHandler implements IQueryHandler<ListRunCodesQuery> {
  public constructor(private readonly codes: FlowRunCodeReadService) {}

  public execute({
    props,
  }: ListRunCodesQuery): Promise<ListRunCodesResponseDto> {
    return this.codes.list(props.taskId);
  }
}
