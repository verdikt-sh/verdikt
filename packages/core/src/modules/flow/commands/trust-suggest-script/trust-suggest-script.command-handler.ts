import { Injectable } from "@nestjs/common";
import { CommandHandler, type ICommandHandler } from "@nestjs/cqrs";
import { TrustSuggestScriptCommand } from "@repo/core/modules/flow/commands/trust-suggest-script/trust-suggest-script.command";
import { FlowService } from "@repo/core/modules/flow/flow.service";

@CommandHandler(TrustSuggestScriptCommand)
@Injectable()
export class TrustSuggestScriptCommandHandler implements ICommandHandler<TrustSuggestScriptCommand> {
  public constructor(private readonly flows: FlowService) {}

  public execute(command: TrustSuggestScriptCommand): Promise<boolean> {
    return this.flows.trustSuggester(command.props);
  }
}
