import { Injectable } from "@nestjs/common";
import { CommandHandler, type ICommandHandler } from "@nestjs/cqrs";
import { HideLabelCommand } from "@repo/core/modules/label/commands/hide-label/hide-label.command";
import type { HideLabelResponseDto } from "@repo/core/modules/label/commands/hide-label/hide-label.response.dto";
import { LabelRenameService } from "@repo/core/modules/label/services/label-rename/label-rename.service";

@CommandHandler(HideLabelCommand)
@Injectable()
export class HideLabelCommandHandler implements ICommandHandler<HideLabelCommand> {
  public constructor(private readonly labels: LabelRenameService) {}

  public execute({ props }: HideLabelCommand): Promise<HideLabelResponseDto> {
    return this.labels.hide(props.orgId, props.label);
  }
}
