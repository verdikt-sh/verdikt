import { Injectable } from "@nestjs/common";
import { type IQueryHandler, QueryHandler } from "@nestjs/cqrs";
import { ListForegroundCommandsQuery } from "@repo/core/modules/terminal/queries/list-foreground-commands/list-foreground-commands.query";
import { TaskCommandService } from "@repo/core/modules/terminal/services/task-command/task-command.service";

@QueryHandler(ListForegroundCommandsQuery)
@Injectable()
export class ListForegroundCommandsQueryHandler implements IQueryHandler<ListForegroundCommandsQuery> {
  public constructor(private readonly commands: TaskCommandService) {}

  public execute({ props }: ListForegroundCommandsQuery): Promise<string[]> {
    return this.commands.ofTask(props.taskId);
  }
}
