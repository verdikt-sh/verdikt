import { Injectable } from "@nestjs/common";
import { CommandHandler, type ICommandHandler } from "@nestjs/cqrs";
import { SignInFlowServerCommand } from "@repo/core/modules/flow/commands/sign-in-flow-server/sign-in-flow-server.command";
import {
  FlowService,
  type McpSignInStart,
} from "@repo/core/modules/flow/flow.service";

@CommandHandler(SignInFlowServerCommand)
@Injectable()
export class SignInFlowServerCommandHandler implements ICommandHandler<SignInFlowServerCommand> {
  public constructor(private readonly flows: FlowService) {}

  public execute(command: SignInFlowServerCommand): Promise<McpSignInStart> {
    return this.flows.signIn(command.props);
  }
}
