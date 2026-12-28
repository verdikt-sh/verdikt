import { Query } from "@nestjs/cqrs";
import type { PreparedStart } from "@repo/core/modules/flow/flow.service";
import type { FlowStartTarget } from "@repo/core/modules/flow/services/flow-run-again/flow-run-again.types";

export class PrepareFlowQuery extends Query<PreparedStart> {
  public constructor(public readonly props: FlowStartTarget) {
    super();
  }
}
