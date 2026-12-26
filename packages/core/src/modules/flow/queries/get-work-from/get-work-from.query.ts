import { Query } from "@nestjs/cqrs";
import type { GetWorkFromResponseDto } from "@repo/core/modules/flow/queries/get-work-from/get-work-from.response.dto";
import type { PlayedRunInput } from "@repo/core/modules/flow/services/flow-run-return/flow-run-return.service";

export class GetWorkFromQuery extends Query<GetWorkFromResponseDto> {
  public constructor(public readonly props: PlayedRunInput) {
    super();
  }
}
