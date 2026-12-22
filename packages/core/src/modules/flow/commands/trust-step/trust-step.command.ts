import { Command } from "@nestjs/cqrs";
import type { TrustFlowInput } from "@repo/core/modules/flow/flow.service";

export interface TrustStepProps {
  sessionId: string;
  questions: TrustFlowInput["questions"];
}

export class TrustStepCommand extends Command<number> {
  public constructor(public readonly props: TrustStepProps) {
    super();
  }
}
