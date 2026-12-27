import { Command } from "@nestjs/cqrs";

import type { ForgetCostsResponseDto } from "~/costs/commands/forget-costs/forget-costs.response.dto";

export interface ForgetCostsProps {
  memberId: string;
  taskIds: readonly string[];
}

export class ForgetCostsCommand extends Command<ForgetCostsResponseDto> {
  public constructor(public readonly props: ForgetCostsProps) {
    super();
  }
}
