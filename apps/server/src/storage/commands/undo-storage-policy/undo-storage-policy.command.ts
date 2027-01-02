import { Command } from "@nestjs/cqrs";

import type { UndoStoragePolicyResponseDto } from "~/storage/commands/undo-storage-policy/undo-storage-policy.response.dto";
import type { StoredKindName } from "~/storage/domain/stored-kind";

export interface UndoStoragePolicyProps {
  kind: StoredKindName;
  revision: number | null;
}

export class UndoStoragePolicyCommand extends Command<UndoStoragePolicyResponseDto> {
  public constructor(public readonly props: UndoStoragePolicyProps) {
    super();
  }
}
