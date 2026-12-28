import { Command } from "@nestjs/cqrs";
import type { RenameLabelResponseDto } from "@repo/core/modules/label/commands/rename-label/rename-label.response.dto";
import type { Label } from "@repo/sdk/label";

export interface RenameLabelProps {
  orgId: string | null;
  from: Label;
  to: Label;
}

export class RenameLabelCommand extends Command<RenameLabelResponseDto> {
  public constructor(public readonly props: RenameLabelProps) {
    super();
  }
}
