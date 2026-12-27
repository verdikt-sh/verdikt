import { Command } from "@nestjs/cqrs";
import type { ChangeSpaceAccountInput } from "@repo/core/modules/agent-account/domain/agent-account.types";

export class ChangeSpaceAccountCommand extends Command<void> {
  public constructor(public readonly props: ChangeSpaceAccountInput) {
    super();
  }
}
