import { Injectable } from "@nestjs/common";
import { type IQueryHandler, QueryHandler } from "@nestjs/cqrs";
import { GetRunCodeFileQuery } from "@repo/core/modules/flow/queries/get-run-code-file/get-run-code-file.query";
import type { GetRunCodeFileResponseDto } from "@repo/core/modules/flow/queries/get-run-code-file/get-run-code-file.response.dto";
import { FlowRunCodeReadService } from "@repo/core/modules/flow/services/flow-run-code-read/flow-run-code-read.service";

@QueryHandler(GetRunCodeFileQuery)
@Injectable()
export class GetRunCodeFileQueryHandler implements IQueryHandler<GetRunCodeFileQuery> {
  public constructor(private readonly codes: FlowRunCodeReadService) {}

  public execute({
    props,
  }: GetRunCodeFileQuery): Promise<GetRunCodeFileResponseDto> {
    return this.codes.fileDiff(props);
  }
}
