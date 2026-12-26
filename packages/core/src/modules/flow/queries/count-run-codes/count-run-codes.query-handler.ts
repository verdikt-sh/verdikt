import { Injectable } from "@nestjs/common";
import { type IQueryHandler, QueryHandler } from "@nestjs/cqrs";
import { CountRunCodesQuery } from "@repo/core/modules/flow/queries/count-run-codes/count-run-codes.query";
import type { CountRunCodesResponseDto } from "@repo/core/modules/flow/queries/count-run-codes/count-run-codes.response.dto";
import { FlowRunCodeReadService } from "@repo/core/modules/flow/services/flow-run-code-read/flow-run-code-read.service";

@QueryHandler(CountRunCodesQuery)
@Injectable()
export class CountRunCodesQueryHandler implements IQueryHandler<CountRunCodesQuery> {
  public constructor(private readonly codes: FlowRunCodeReadService) {}

  public execute({
    props,
  }: CountRunCodesQuery): Promise<CountRunCodesResponseDto> {
    return this.codes.counts(props.taskId);
  }
}
