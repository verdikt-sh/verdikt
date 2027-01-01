import { Command } from "@nestjs/cqrs";
import type { RemoveStoredItemsResponseDto } from "@repo/core/modules/device-storage/commands/remove-stored-items/remove-stored-items.response.dto";
import type { ItemRef } from "@repo/core/modules/device-storage/domain/device-storage/device-storage.types";

export interface RemoveStoredItemsProps {
  items: readonly ItemRef[];
}

export class RemoveStoredItemsCommand extends Command<RemoveStoredItemsResponseDto> {
  public constructor(public readonly props: RemoveStoredItemsProps) {
    super();
  }
}
