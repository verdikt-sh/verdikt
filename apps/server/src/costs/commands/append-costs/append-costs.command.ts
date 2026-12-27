import { Command } from "@nestjs/cqrs";
import type {
  SharedCostSession,
  SharedCostSlot,
} from "@repo/server-contract/costs.contract";

import type { AppendCostsResponseDto } from "~/costs/commands/append-costs/append-costs.response.dto";

export interface AppendCostsProps {
  memberId: string;
  slots: readonly SharedCostSlot[];
  sessions: readonly SharedCostSession[];
}

export class AppendCostsCommand extends Command<AppendCostsResponseDto> {
  public constructor(public readonly props: AppendCostsProps) {
    super();
  }
}
