import { Injectable } from "@nestjs/common";
import { CommandHandler, type ICommandHandler } from "@nestjs/cqrs";
import { SetLabelsCommand } from "@repo/core/modules/label/commands/set-labels/set-labels.command";
import { LabelEditService } from "@repo/core/modules/label/services/label-edit/label-edit.service";

@CommandHandler(SetLabelsCommand)
@Injectable()
export class SetLabelsCommandHandler implements ICommandHandler<SetLabelsCommand> {
  public constructor(private readonly labels: LabelEditService) {}

  public execute({ props }: SetLabelsCommand): Promise<void> {
    return this.labels.set(props);
  }
}
