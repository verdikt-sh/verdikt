import { Injectable } from "@nestjs/common";
import { type IQueryHandler, QueryHandler } from "@nestjs/cqrs";
import { GetRunCodeQuery } from "@repo/core/modules/flow/queries/get-run-code/get-run-code.query";
import type { GetRunCodeResponseDto } from "@repo/core/modules/flow/queries/get-run-code/get-run-code.response.dto";
import { FlowRunCodeReadService } from "@repo/core/modules/flow/services/flow-run-code-read/flow-run-code-read.service";

@QueryHandler(GetRunCodeQuery)
@Injectable()
export class GetRunCodeQueryHandler implements IQueryHandler<GetRunCodeQuery> {
  public constructor(private readonly codes: FlowRunCodeReadService) {}

  public execute({ props }: GetRunCodeQuery): Promise<GetRunCodeResponseDto> {
    return this.codes.read(props);
  }
}
