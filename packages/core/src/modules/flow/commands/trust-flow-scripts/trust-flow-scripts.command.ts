import { Command } from "@nestjs/cqrs";
import type { TrustFlowInput } from "@repo/core/modules/flow/flow.service";
import type { FlowStartTarget } from "@repo/core/modules/flow/services/flow-run-again/flow-run-again.types";

export interface TrustFlowScriptsProps {
  start: FlowStartTarget;
  questions: TrustFlowInput["questions"];
}

export class TrustFlowScriptsCommand extends Command<number> {
  public constructor(public readonly props: TrustFlowScriptsProps) {
    super();
  }
}
