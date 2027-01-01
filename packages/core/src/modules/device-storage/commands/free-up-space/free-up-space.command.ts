import { Command } from "@nestjs/cqrs";
import type { FreeUpSpaceResponseDto } from "@repo/core/modules/device-storage/commands/free-up-space/free-up-space.response.dto";
import type { FreeUpGroupId } from "@repo/core/modules/device-storage/domain/device-storage/device-storage.types";

export interface FreeUpSpaceProps {
  groups: readonly FreeUpGroupId[];
}

export class FreeUpSpaceCommand extends Command<FreeUpSpaceResponseDto> {
  public constructor(public readonly props: FreeUpSpaceProps) {
    super();
  }
}
