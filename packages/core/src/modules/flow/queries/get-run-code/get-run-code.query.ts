import { Query } from "@nestjs/cqrs";
import type { GetRunCodeResponseDto } from "@repo/core/modules/flow/queries/get-run-code/get-run-code.response.dto";
import type { RunCodeReadInput } from "@repo/core/modules/flow/services/flow-run-code-read/flow-run-code-read.service";

export class GetRunCodeQuery extends Query<GetRunCodeResponseDto> {
  public constructor(public readonly props: RunCodeReadInput) {
    super();
  }
}
