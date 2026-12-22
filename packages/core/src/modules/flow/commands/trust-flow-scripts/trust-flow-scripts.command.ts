import { Command } from "@nestjs/cqrs";
import type { TrustFlowInput } from "@repo/core/modules/flow/flow.service";

export class TrustFlowScriptsCommand extends Command<number> {
  public constructor(public readonly props: TrustFlowInput) {
    super();
  }
}
