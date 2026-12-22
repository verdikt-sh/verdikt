import { Query } from "@nestjs/cqrs";
import type { StartCheck } from "@repo/core/modules/flow/flow.service";

export interface PrepareStepProps {
  sessionId: string;
}

export class PrepareStepQuery extends Query<StartCheck> {
  public constructor(public readonly props: PrepareStepProps) {
    super();
  }
}
