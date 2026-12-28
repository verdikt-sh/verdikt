import { Injectable } from "@nestjs/common";
import { CommandHandler, type ICommandHandler } from "@nestjs/cqrs";
import { UndoLabelNamesCommand } from "@repo/core/modules/label/commands/undo-label-names/undo-label-names.command";
import { LabelRenameService } from "@repo/core/modules/label/services/label-rename/label-rename.service";

@CommandHandler(UndoLabelNamesCommand)
@Injectable()
export class UndoLabelNamesCommandHandler implements ICommandHandler<UndoLabelNamesCommand> {
  public constructor(private readonly labels: LabelRenameService) {}

  public execute({ props }: UndoLabelNamesCommand): Promise<void> {
    return this.labels.undo(props.orgId, props.undo);
  }
}
