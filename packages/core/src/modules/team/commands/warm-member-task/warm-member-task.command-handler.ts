import { Injectable } from "@nestjs/common";
import { CommandHandler, type ICommandHandler } from "@nestjs/cqrs";
import { WarmMemberTaskCommand } from "@repo/core/modules/team/commands/warm-member-task/warm-member-task.command";
import {
  MemberTaskWarmingService,
  type WarmedTask,
} from "@repo/core/modules/team/services/member-task-warming/member-task-warming.service";

@CommandHandler(WarmMemberTaskCommand)
@Injectable()
export class WarmMemberTaskCommandHandler implements ICommandHandler<WarmMemberTaskCommand> {
  public constructor(private readonly warming: MemberTaskWarmingService) {}

  public execute({ props }: WarmMemberTaskCommand): Promise<WarmedTask> {
    return this.warming.onHover(props);
  }
}
