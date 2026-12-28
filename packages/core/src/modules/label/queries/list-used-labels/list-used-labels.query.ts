import { Query } from "@nestjs/cqrs";
import type { ListUsedLabelsResponseDto } from "@repo/core/modules/label/queries/list-used-labels/list-used-labels.response.dto";

export interface ListUsedLabelsProps {
  orgId: string | null;
}

export class ListUsedLabelsQuery extends Query<ListUsedLabelsResponseDto> {
  public constructor(public readonly props: ListUsedLabelsProps) {
    super();
  }
}
