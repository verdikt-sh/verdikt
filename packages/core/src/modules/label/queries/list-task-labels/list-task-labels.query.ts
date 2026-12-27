import { Query } from "@nestjs/cqrs";
import type { ListTaskLabelsResponseDto } from "@repo/core/modules/label/queries/list-task-labels/list-task-labels.response.dto";

export interface ListTaskLabelsProps {
  orgId: string | null;
}

export class ListTaskLabelsQuery extends Query<ListTaskLabelsResponseDto> {
  public constructor(public readonly props: ListTaskLabelsProps) {
    super();
  }
}
