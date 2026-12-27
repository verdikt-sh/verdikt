import { Command } from "@nestjs/cqrs";
import type { HideLabelResponseDto } from "@repo/core/modules/label/commands/hide-label/hide-label.response.dto";
import type { Label } from "@repo/sdk/label";

export interface HideLabelProps {
  orgId: string | null;
  label: Label;
}

export class HideLabelCommand extends Command<HideLabelResponseDto> {
  public constructor(public readonly props: HideLabelProps) {
    super();
  }
}
