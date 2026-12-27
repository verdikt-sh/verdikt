import { Query } from "@nestjs/cqrs";
import type { FlowAsksInput } from "@repo/core/modules/automation/automation.service";

export class GetFlowAsksQuery extends Query<number | null> {
  public constructor(public readonly props: FlowAsksInput) {
    super();
  }
}
