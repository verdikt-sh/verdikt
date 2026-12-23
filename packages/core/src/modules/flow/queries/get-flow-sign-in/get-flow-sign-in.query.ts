import { Query } from "@nestjs/cqrs";
import type { FlowStartTarget } from "@repo/core/modules/flow/services/flow-run-again/flow-run-again.types";

export interface GetFlowSignInProps {
  start: FlowStartTarget;
  server: string;
}

export class GetFlowSignInQuery extends Query<boolean> {
  public constructor(public readonly props: GetFlowSignInProps) {
    super();
  }
}
