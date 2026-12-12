import { Command } from "@nestjs/cqrs";

import type { SetStoragePolicyResponseDto } from "~/storage/commands/set-storage-policy/set-storage-policy.response.dto";
import type { StorageLimits } from "~/storage/domain/storage-policy";
import type { StoredKindName } from "~/storage/domain/stored-kind";

export interface SetStoragePolicyProps {
  memberId: string;
  kind: StoredKindName;
  limits: StorageLimits;
  confirmed: boolean;
  revision: number;
}

export class SetStoragePolicyCommand extends Command<SetStoragePolicyResponseDto> {
  public constructor(public readonly props: SetStoragePolicyProps) {
    super();
  }
}
