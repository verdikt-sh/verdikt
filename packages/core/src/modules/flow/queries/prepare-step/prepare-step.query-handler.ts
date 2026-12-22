import { Injectable } from "@nestjs/common";
import { type IQueryHandler, QueryHandler } from "@nestjs/cqrs";
import type { StartCheck } from "@repo/core/modules/flow/flow.service";
import { PrepareStepQuery } from "@repo/core/modules/flow/queries/prepare-step/prepare-step.query";
import { FlowStepTrustService } from "@repo/core/modules/flow/services/flow-step-trust/flow-step-trust.service";

@QueryHandler(PrepareStepQuery)
@Injectable()
export class PrepareStepQueryHandler implements IQueryHandler<PrepareStepQuery> {
  public constructor(private readonly trust: FlowStepTrustService) {}

  public execute({ props }: PrepareStepQuery): Promise<StartCheck> {
    return this.trust.prepare(props.sessionId);
  }
}
