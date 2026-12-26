import { Injectable } from "@nestjs/common";
import { CommandHandler, type ICommandHandler } from "@nestjs/cqrs";
import { PutBackMergeCommand } from "@repo/core/modules/variant/commands/put-back-merge/put-back-merge.command";
import {
  LeftConflictService,
  type MergePutBack,
} from "@repo/core/modules/variant/services/left-conflict/left-conflict.service";

@CommandHandler(PutBackMergeCommand)
@Injectable()
export class PutBackMergeCommandHandler implements ICommandHandler<PutBackMergeCommand> {
  public constructor(private readonly conflicts: LeftConflictService) {}

  public execute({ props }: PutBackMergeCommand): Promise<MergePutBack> {
    return this.conflicts.putBack(props.taskId);
  }
}
