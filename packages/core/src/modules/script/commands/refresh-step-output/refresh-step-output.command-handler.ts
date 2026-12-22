import { Injectable } from "@nestjs/common";
import { CommandHandler, type ICommandHandler } from "@nestjs/cqrs";
import { RefreshStepOutputCommand } from "@repo/core/modules/script/commands/refresh-step-output/refresh-step-output.command";
import {
  type OutputRefreshAnswer,
  OutputRefreshService,
} from "@repo/core/modules/script/services/output-refresh/output-refresh.service";

@CommandHandler(RefreshStepOutputCommand)
@Injectable()
export class RefreshStepOutputCommandHandler implements ICommandHandler<RefreshStepOutputCommand> {
  public constructor(private readonly refreshes: OutputRefreshService) {}

  public execute({
    props,
  }: RefreshStepOutputCommand): Promise<OutputRefreshAnswer | null> {
    return this.refreshes.refresh(props);
  }
}
