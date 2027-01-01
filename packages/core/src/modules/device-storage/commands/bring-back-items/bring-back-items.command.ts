import { Command } from "@nestjs/cqrs";
import type { BringBackItemsResponseDto } from "@repo/core/modules/device-storage/commands/bring-back-items/bring-back-items.response.dto";
import type { ItemRef } from "@repo/core/modules/device-storage/domain/device-storage/device-storage.types";

export interface BringBackItemsProps {
  items: readonly ItemRef[];
}

export class BringBackItemsCommand extends Command<BringBackItemsResponseDto> {
  public constructor(public readonly props: BringBackItemsProps) {
    super();
  }
}
