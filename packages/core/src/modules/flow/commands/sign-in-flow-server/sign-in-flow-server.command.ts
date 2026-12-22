import { Command } from "@nestjs/cqrs";
import type { McpSignInStart } from "@repo/core/modules/flow/flow.service";
import type { FlowStartTarget } from "@repo/core/modules/flow/services/flow-run-again/flow-run-again.types";

export interface SignInFlowServerProps {
  start: FlowStartTarget;
  server: string;
}

export class SignInFlowServerCommand extends Command<McpSignInStart> {
  public constructor(public readonly props: SignInFlowServerProps) {
    super();
  }
}
