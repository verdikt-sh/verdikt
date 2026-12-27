import { Injectable } from "@nestjs/common";
import { CommandHandler, type ICommandHandler } from "@nestjs/cqrs";
import { DismissFoundLabelCommand } from "@repo/core/modules/label/commands/dismiss-found-label/dismiss-found-label.command";
import { LabelEditService } from "@repo/core/modules/label/services/label-edit/label-edit.service";

@CommandHandler(DismissFoundLabelCommand)
@Injectable()
export class DismissFoundLabelCommandHandler implements ICommandHandler<DismissFoundLabelCommand> {
  public constructor(private readonly labels: LabelEditService) {}

  public execute({ props }: DismissFoundLabelCommand): Promise<void> {
    return this.labels.dismissFound(props);
  }
}
