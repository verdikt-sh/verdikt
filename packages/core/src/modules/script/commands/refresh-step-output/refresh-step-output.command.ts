import { Command } from "@nestjs/cqrs";
import type {
  RefreshStepOutputProps,
  RefreshStepOutputResponseDto,
} from "@repo/core/modules/script/commands/refresh-step-output/refresh-step-output.response.dto";

export class RefreshStepOutputCommand extends Command<RefreshStepOutputResponseDto | null> {
  public constructor(public readonly props: RefreshStepOutputProps) {
    super();
  }
}
