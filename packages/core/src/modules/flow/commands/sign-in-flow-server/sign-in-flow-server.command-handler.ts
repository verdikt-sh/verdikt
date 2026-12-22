import { Injectable } from "@nestjs/common";
import { CommandHandler, type ICommandHandler } from "@nestjs/cqrs";
import { SignInFlowServerCommand } from "@repo/core/modules/flow/commands/sign-in-flow-server/sign-in-flow-server.command";
import {
  FlowService,
  type McpSignInStart,
} from "@repo/core/modules/flow/flow.service";
import { FlowRunAgainService } from "@repo/core/modules/flow/services/flow-run-again/flow-run-again.service";

@CommandHandler(SignInFlowServerCommand)
@Injectable()
export class SignInFlowServerCommandHandler implements ICommandHandler<SignInFlowServerCommand> {
  public constructor(
    private readonly flows: FlowService,
    private readonly again: FlowRunAgainService,
  ) {}

  public async execute({
    props: { start, server },
  }: SignInFlowServerCommand): Promise<McpSignInStart> {
    return this.flows.signIn({
      ...(await this.again.startOf(start)),
      server,
    });
  }
}
