import { Injectable } from "@nestjs/common";
import { type IQueryHandler, QueryHandler } from "@nestjs/cqrs";
import { CheckpointService } from "@repo/core/modules/checkpoint/checkpoint.service";
import { GetPutBackQuery } from "@repo/core/modules/checkpoint/queries/get-put-back/get-put-back.query";

@QueryHandler(GetPutBackQuery)
@Injectable()
export class GetPutBackQueryHandler implements IQueryHandler<GetPutBackQuery> {
  public constructor(private readonly checkpoints: CheckpointService) {}

  public execute({ props }: GetPutBackQuery): Promise<boolean> {
    return this.checkpoints.wasPutBack(props.taskId);
  }
}
