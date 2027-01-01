import { Command } from "@nestjs/cqrs";
import type { SetSendRuleResponseDto } from "@repo/core/modules/device-storage/commands/set-send-rule/set-send-rule.response.dto";
import type { SendRuleChange } from "@repo/core/modules/device-storage/domain/send-rules/send-rules.types";

export interface SetSendRuleProps extends SendRuleChange {
  orgId: string;
}

export class SetSendRuleCommand extends Command<SetSendRuleResponseDto> {
  public constructor(public readonly props: SetSendRuleProps) {
    super();
  }
}
