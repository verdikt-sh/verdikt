import { Query } from "@nestjs/cqrs";
import type { FlowLaunchFrom } from "@repo/core/modules/flow/domain/flow/flow.types";
import type { FlowDetailResponseDto } from "@repo/core/modules/flow/queries/get-flow/get-flow.response.dto";
import type { StartRefAsk } from "@repo/core/modules/repo/repo.service";

export interface GetFlowProps extends StartRefAsk {
  id: string;
  from: FlowLaunchFrom;
}

export class GetFlowQuery extends Query<FlowDetailResponseDto | null> {
  public constructor(public readonly props: GetFlowProps) {
    super();
  }
}
