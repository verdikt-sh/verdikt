import { Command } from "@nestjs/cqrs";
import type { SuggesterTrustInput } from "@repo/core/modules/flow/flow.service";

export class TrustSuggestScriptCommand extends Command<boolean> {
  public constructor(public readonly props: SuggesterTrustInput) {
    super();
  }
}
