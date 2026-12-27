import { Query } from "@nestjs/cqrs";
import type { OccurrenceDetailResponseDto } from "@repo/core/modules/automation/queries/get-occurrence/get-occurrence.response.dto";

export class GetOccurrenceQuery extends Query<OccurrenceDetailResponseDto | null> {
  public constructor(public readonly props: { id: string }) {
    super();
  }
}
