import { Command } from "@nestjs/cqrs";
import type { EnterSignInCodeInput } from "@repo/core/modules/agent-account/domain/agent-account.types";

export class EnterSignInCodeCommand extends Command<void> {
  public constructor(public readonly props: EnterSignInCodeInput) {
    super();
  }
}
