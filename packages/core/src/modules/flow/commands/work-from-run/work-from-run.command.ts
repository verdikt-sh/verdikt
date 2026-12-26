import { Command } from "@nestjs/cqrs";
import type { PlayedRunInput } from "@repo/core/modules/flow/services/flow-run-return/flow-run-return.service";

export class WorkFromRunCommand extends Command<string | null> {
  public constructor(public readonly props: PlayedRunInput) {
    super();
  }
}
