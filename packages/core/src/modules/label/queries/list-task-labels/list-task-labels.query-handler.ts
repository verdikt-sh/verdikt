import { Injectable } from "@nestjs/common";
import { type IQueryHandler, QueryHandler } from "@nestjs/cqrs";
import { ListTaskLabelsQuery } from "@repo/core/modules/label/queries/list-task-labels/list-task-labels.query";
import type { ListTaskLabelsResponseDto } from "@repo/core/modules/label/queries/list-task-labels/list-task-labels.response.dto";
import { LabelReadService } from "@repo/core/modules/label/services/label-read/label-read.service";

@QueryHandler(ListTaskLabelsQuery)
@Injectable()
export class ListTaskLabelsQueryHandler implements IQueryHandler<ListTaskLabelsQuery> {
  public constructor(private readonly labels: LabelReadService) {}

  public async execute({
    props,
  }: ListTaskLabelsQuery): Promise<ListTaskLabelsResponseDto> {
    return { tasks: await this.labels.tasksIn(props.orgId) };
  }
}
