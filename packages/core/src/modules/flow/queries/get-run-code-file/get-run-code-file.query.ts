import { Query } from "@nestjs/cqrs";
import type { CodeFileInput } from "@repo/core/modules/checkpoint/checkpoint.service";
import type { GetRunCodeFileResponseDto } from "@repo/core/modules/flow/queries/get-run-code-file/get-run-code-file.response.dto";

export class GetRunCodeFileQuery extends Query<GetRunCodeFileResponseDto> {
  public constructor(public readonly props: CodeFileInput) {
    super();
  }
}
