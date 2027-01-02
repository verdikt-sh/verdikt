import { Command } from "@nestjs/cqrs";

import type { SetStorageLimitResponseDto } from "~/storage/commands/set-storage-limit/set-storage-limit.response.dto";

export interface SetStorageLimitProps {
  memberId: string;
  maxBytes: number | null;
  revision: number;
}

export class SetStorageLimitCommand extends Command<SetStorageLimitResponseDto> {
  public constructor(public readonly props: SetStorageLimitProps) {
    super();
  }
}
