import { Command } from "@nestjs/cqrs";
import type { SetStorageLimitResponseDto } from "@repo/core/modules/insights/commands/set-storage-limit/set-storage-limit.response.dto";
import type { StorageLimitChange } from "@repo/core/modules/insights/domain/insights/insights.types";

export interface SetStorageLimitProps extends StorageLimitChange {
  orgId: string;
}

export class SetStorageLimitCommand extends Command<SetStorageLimitResponseDto> {
  public constructor(public readonly props: SetStorageLimitProps) {
    super();
  }
}
