import { Injectable } from "@nestjs/common";
import { CommandHandler, type ICommandHandler } from "@nestjs/cqrs";
import { CheckpointService } from "@repo/core/modules/checkpoint/checkpoint.service";
import { ReadPutBackCommand } from "@repo/core/modules/checkpoint/commands/read-put-back/read-put-back.command";

@CommandHandler(ReadPutBackCommand)
@Injectable()
export class ReadPutBackCommandHandler implements ICommandHandler<ReadPutBackCommand> {
  public constructor(private readonly checkpoints: CheckpointService) {}

  public execute({ props }: ReadPutBackCommand): Promise<void> {
    return this.checkpoints.readPutBack(props.taskId);
  }
}
