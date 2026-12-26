import { Query } from "@nestjs/cqrs";
import type { CountRunCodesResponseDto } from "@repo/core/modules/flow/queries/count-run-codes/count-run-codes.response.dto";

export class CountRunCodesQuery extends Query<CountRunCodesResponseDto> {
  public constructor(public readonly props: { taskId: string }) {
    super();
  }
}
