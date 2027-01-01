import { Query } from "@nestjs/cqrs";
import type { ItemsAsked } from "@repo/core/modules/device-storage/domain/device-storage/device-storage.types";
import type { ListStoredItemsResponseDto } from "@repo/core/modules/device-storage/queries/list-stored-items/list-stored-items.response.dto";

export interface ListStoredItemsProps extends ItemsAsked {}

export class ListStoredItemsQuery extends Query<ListStoredItemsResponseDto> {
  public constructor(public readonly props: ListStoredItemsProps) {
    super();
  }
}
