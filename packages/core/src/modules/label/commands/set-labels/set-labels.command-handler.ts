import { Injectable } from "@nestjs/common";
import { CommandHandler, type ICommandHandler } from "@nestjs/cqrs";
import { SetLabelsCommand } from "@repo/core/modules/label/commands/set-labels/set-labels.command";
import { LabelEditService } from "@repo/core/modules/label/services/label-edit/label-edit.service";
import { LabelFillService } from "@repo/core/modules/label/services/label-fill/label-fill.service";

@CommandHandler(SetLabelsCommand)
@Injectable()
export class SetLabelsCommandHandler implements ICommandHandler<SetLabelsCommand> {
  public constructor(
    private readonly labels: LabelEditService,
    private readonly fills: LabelFillService,
  ) {}

  public async execute({
    props: { taskId, set, remove, filledBy },
  }: SetLabelsCommand): Promise<void> {
    if (filledBy === null) {
      await this.labels.set({ taskId, set, remove });
      return;
    }
    if (remove.length > 0) {
      await this.labels.set({ taskId, set: [], remove });
    }
    if (set.length > 0) {
      await this.fills.fillAs(filledBy, { taskId, labels: set });
    }
  }
}
