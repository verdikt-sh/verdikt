import { Command } from "@nestjs/cqrs";
import type { TrustTriggerToolInput } from "@repo/core/modules/automation/automation.service";
import type { TrustTriggerToolResponseDto } from "@repo/core/modules/automation/commands/trust-trigger-tool/trust-trigger-tool.response.dto";

export class TrustTriggerToolCommand extends Command<TrustTriggerToolResponseDto> {
  public constructor(public readonly props: TrustTriggerToolInput) {
    super();
  }
}
