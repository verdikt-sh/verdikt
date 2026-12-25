import { Command } from "@nestjs/cqrs";
import type {
  VersionChoice,
  VersionChoiceOutcome,
} from "@repo/core/modules/flow/flow.service";

export type { VersionChoiceOutcome } from "@repo/core/modules/flow/flow.service";

export class ChooseVersionCommand extends Command<VersionChoiceOutcome> {
  public constructor(public readonly props: VersionChoice) {
    super();
  }
}
