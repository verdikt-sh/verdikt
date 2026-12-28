import { Injectable } from "@nestjs/common";
import { type IQueryHandler, QueryHandler } from "@nestjs/cqrs";
import { ListUsedLabelsQuery } from "@repo/core/modules/label/queries/list-used-labels/list-used-labels.query";
import type { ListUsedLabelsResponseDto } from "@repo/core/modules/label/queries/list-used-labels/list-used-labels.response.dto";
import { LabelReadService } from "@repo/core/modules/label/services/label-read/label-read.service";

@QueryHandler(ListUsedLabelsQuery)
@Injectable()
export class ListUsedLabelsQueryHandler implements IQueryHandler<ListUsedLabelsQuery> {
  public constructor(private readonly labels: LabelReadService) {}

  public async execute({
    props,
  }: ListUsedLabelsQuery): Promise<ListUsedLabelsResponseDto> {
    const [labels, renamed] = await Promise.all([
      this.labels.usedIn(props.orgId),
      this.labels.renamedIn(props.orgId),
    ]);
    return { labels, renamed };
  }
}
