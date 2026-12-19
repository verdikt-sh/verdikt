import { Command } from "@nestjs/cqrs";
import type {
  McpSignInStart,
  SignInFlowInput,
} from "@repo/core/modules/flow/flow.service";

export class SignInFlowServerCommand extends Command<McpSignInStart> {
  public constructor(public readonly props: SignInFlowInput) {
    super();
  }
}
