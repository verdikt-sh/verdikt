import { Query } from "@nestjs/cqrs";
import type { ListRunCodesResponseDto } from "@repo/core/modules/flow/queries/list-run-codes/list-run-codes.response.dto";

export class ListRunCodesQuery extends Query<ListRunCodesResponseDto> {
  public constructor(public readonly props: { taskId: string }) {
    super();
  }
}
