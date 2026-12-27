import { Query } from "@nestjs/cqrs";
import type { CostsWho } from "@repo/server-contract/costs.contract";

import type { PullCostsResponseDto } from "~/costs/queries/pull-costs/pull-costs.response.dto";

export interface PullCostsProps {
  memberId: string;
  after: number;
  limit: number;
  who: CostsWho;
}

export class PullCostsQuery extends Query<PullCostsResponseDto> {
  public constructor(public readonly props: PullCostsProps) {
    super();
  }
}
