import { Query } from "@nestjs/cqrs";
import type { UnsentItemResponseDto } from "@repo/core/modules/sync/queries/list-unsent/list-unsent.response.dto";

export interface ListUnsentProps {
  orgId: string;
}

export class ListUnsentQuery extends Query<UnsentItemResponseDto[]> {
  public constructor(public readonly props: ListUnsentProps) {
    super();
  }
}
