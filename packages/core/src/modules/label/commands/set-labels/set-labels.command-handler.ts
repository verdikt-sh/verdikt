import { Injectable } from "@nestjs/common";
import { CommandHandler, type ICommandHandler } from "@nestjs/cqrs";
import { SetLabelsCommand } from "@repo/core/modules/label/commands/set-labels/set-labels.command";
import { LabelOriginService } from "@repo/core/modules/label/services/label-origin/label-origin.service";

@CommandHandler(SetLabelsCommand)
@Injectable()
export class SetLabelsCommandHandler implements ICommandHandler<SetLabelsCommand> {
  public constructor(private readonly origins: LabelOriginService) {}

  public async execute({
    props: { actor, ...change },
  }: SetLabelsCommand): Promise<void> {
    await this.origins.setAs(actor, change);
  }
}
