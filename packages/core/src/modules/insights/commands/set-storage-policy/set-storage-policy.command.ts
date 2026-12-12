import { Command } from "@nestjs/cqrs";
import type { SetStoragePolicyResponseDto } from "@repo/core/modules/insights/commands/set-storage-policy/set-storage-policy.response.dto";
import type { StoragePolicyChange } from "@repo/core/modules/insights/domain/insights/insights.types";

export interface SetStoragePolicyProps extends StoragePolicyChange {
  orgId: string;
}

export class SetStoragePolicyCommand extends Command<SetStoragePolicyResponseDto> {
  public constructor(public readonly props: SetStoragePolicyProps) {
    super();
  }
}
