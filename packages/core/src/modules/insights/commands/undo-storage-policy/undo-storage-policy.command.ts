import { Command } from "@nestjs/cqrs";
import type { UndoStoragePolicyResponseDto } from "@repo/core/modules/insights/commands/undo-storage-policy/undo-storage-policy.response.dto";
import type { PrunableKind } from "@repo/core/modules/insights/domain/insights/insights.types";

export interface UndoStoragePolicyProps {
  orgId: string;
  kind: PrunableKind;
  revision: number;
}

export class UndoStoragePolicyCommand extends Command<UndoStoragePolicyResponseDto> {
  public constructor(public readonly props: UndoStoragePolicyProps) {
    super();
  }
}
