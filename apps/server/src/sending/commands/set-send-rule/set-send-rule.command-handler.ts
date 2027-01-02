import { Inject, Injectable } from "@nestjs/common";
import { CommandHandler, EventBus, type ICommandHandler } from "@nestjs/cqrs";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import { canRequire } from "@repo/server-contract/send-rule";

import { AccountsService } from "~/accounts/accounts.service";
import { SetSendRuleCommand } from "~/sending/commands/set-send-rule/set-send-rule.command";
import type { SetSendRuleResponseDto } from "~/sending/commands/set-send-rule/set-send-rule.response.dto";
import {
  SEND_RULE_REPOSITORY,
  type SendRuleRepositoryPort,
} from "~/sending/database/send-rule.repository.port";
import { SendRulesChangedEvent } from "~/sending/domain/send-rules-changed.event";
import {
  SendRuleRefusedException,
  SendRulesChangedException,
} from "~/sending/domain/sending.exceptions";

@CommandHandler(SetSendRuleCommand)
@Injectable()
export class SetSendRuleCommandHandler implements ICommandHandler<SetSendRuleCommand> {
  public constructor(
    @Inject(SEND_RULE_REPOSITORY)
    private readonly rules: SendRuleRepositoryPort,
    private readonly accounts: AccountsService,
    private readonly clock: ClockService,
    @Inject(EventBus) private readonly events: Pick<EventBus, "publish">,
  ) {}

  public async execute({
    props: { memberId, kind, rule, revision },
  }: SetSendRuleCommand): Promise<SetSendRuleResponseDto> {
    if (rule === "required" && !canRequire(kind)) {
      throw new SendRuleRefusedException();
    }
    const organizationId = this.accounts.organizationId();
    const isSet = await this.rules.set({
      organizationId,
      kind,
      rule,
      revision,
      memberId,
      at: this.clock.now(),
    });
    if (!isSet) {
      throw new SendRulesChangedException();
    }
    this.events.publish(new SendRulesChangedEvent(organizationId));
    return { revision: revision + 1 };
  }
}
