import { Injectable } from "@nestjs/common";
import { CommandHandler, type ICommandHandler } from "@nestjs/cqrs";
import { RenameLabelCommand } from "@repo/core/modules/label/commands/rename-label/rename-label.command";
import type { RenameLabelResponseDto } from "@repo/core/modules/label/commands/rename-label/rename-label.response.dto";
import { LabelRenameService } from "@repo/core/modules/label/services/label-rename/label-rename.service";

@CommandHandler(RenameLabelCommand)
@Injectable()
export class RenameLabelCommandHandler implements ICommandHandler<RenameLabelCommand> {
  public constructor(private readonly labels: LabelRenameService) {}

  public execute({
    props,
  }: RenameLabelCommand): Promise<RenameLabelResponseDto> {
    return this.labels.rename(props);
  }
}
