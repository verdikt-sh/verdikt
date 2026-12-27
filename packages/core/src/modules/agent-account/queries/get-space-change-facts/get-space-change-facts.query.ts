import { Query } from "@nestjs/cqrs";
import type { SpaceChangeInput } from "@repo/core/modules/agent-account/domain/agent-account.types";
import type { GetSpaceChangeFactsResponseDto } from "@repo/core/modules/agent-account/queries/get-space-change-facts/get-space-change-facts.response.dto";

export class GetSpaceChangeFactsQuery extends Query<GetSpaceChangeFactsResponseDto> {
  public constructor(public readonly props: SpaceChangeInput) {
    super();
  }
}
