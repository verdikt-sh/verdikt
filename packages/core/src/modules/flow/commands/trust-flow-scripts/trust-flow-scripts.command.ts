import { Command } from "@nestjs/cqrs";
import type { ShownFlowTrust } from "@repo/core/modules/flow/domain/flow/tool-trust.types";
import type { TrustFlowInput } from "@repo/core/modules/flow/flow.service";
import type { FlowStartTarget } from "@repo/core/modules/flow/services/flow-run-again/flow-run-again.types";
import type { ShownTool } from "@repo/core/modules/tool/tool.service";

export interface TrustFlowScriptsProps {
  start: FlowStartTarget;
  questions: TrustFlowInput["questions"];
  tools: readonly ShownTool[];
  flowTrusts: readonly ShownFlowTrust[];
}

export class TrustFlowScriptsCommand extends Command<number> {
  public constructor(public readonly props: TrustFlowScriptsProps) {
    super();
  }
}
