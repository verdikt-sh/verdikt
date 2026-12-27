import { Command } from "@nestjs/cqrs";
import type { ChooseSessionAccountInput } from "@repo/core/modules/agent-account/domain/agent-account.types";

export class ChooseSessionAccountCommand extends Command<void> {
  public constructor(public readonly props: ChooseSessionAccountInput) {
    super();
  }
}
