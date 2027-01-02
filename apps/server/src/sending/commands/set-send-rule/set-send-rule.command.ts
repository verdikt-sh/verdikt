import { Command } from "@nestjs/cqrs";
import type { SendKind, SendRule } from "@repo/server-contract/send-rule";

import type { SetSendRuleResponseDto } from "~/sending/commands/set-send-rule/set-send-rule.response.dto";

export interface SetSendRuleProps {
  memberId: string;
  kind: SendKind;
  rule: SendRule;
  revision: number;
}

export class SetSendRuleCommand extends Command<SetSendRuleResponseDto> {
  public constructor(public readonly props: SetSendRuleProps) {
    super();
  }
}
