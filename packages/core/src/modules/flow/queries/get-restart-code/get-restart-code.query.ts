import { Query } from "@nestjs/cqrs";
import type { GetRestartCodeResponseDto } from "@repo/core/modules/flow/queries/get-restart-code/get-restart-code.response.dto";
import type { RestartedStep } from "@repo/core/modules/flow/services/flow-run-return/flow-run-return.service";

export class GetRestartCodeQuery extends Query<GetRestartCodeResponseDto> {
  public constructor(public readonly props: RestartedStep) {
    super();
  }
}
