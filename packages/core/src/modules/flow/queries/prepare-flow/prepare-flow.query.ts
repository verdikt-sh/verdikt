import { Query } from "@nestjs/cqrs";
import type {
  ExpandInput,
  StartCheck,
} from "@repo/core/modules/flow/flow.service";

export class PrepareFlowQuery extends Query<StartCheck> {
  public constructor(public readonly props: ExpandInput) {
    super();
  }
}
