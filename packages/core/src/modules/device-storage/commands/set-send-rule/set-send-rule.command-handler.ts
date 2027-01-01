import { Injectable } from "@nestjs/common";
import { CommandHandler, type ICommandHandler } from "@nestjs/cqrs";
import { SetSendRuleCommand } from "@repo/core/modules/device-storage/commands/set-send-rule/set-send-rule.command";
import type { SetSendRuleResponseDto } from "@repo/core/modules/device-storage/commands/set-send-rule/set-send-rule.response.dto";
import { SendRulesService } from "@repo/core/modules/device-storage/services/send-rules/send-rules.service";

@CommandHandler(SetSendRuleCommand)
@Injectable()
export class SetSendRuleCommandHandler implements ICommandHandler<SetSendRuleCommand> {
  public constructor(private readonly rules: SendRulesService) {}

  public execute({
    props,
  }: SetSendRuleCommand): Promise<SetSendRuleResponseDto> {
    return this.rules.set(props);
  }
}
