import { Query } from "@nestjs/cqrs";
import type { ListMoveStatusesResponseDto } from "@repo/core/modules/device-storage/queries/list-move-statuses/list-move-statuses.response.dto";

export class ListMoveStatusesQuery extends Query<ListMoveStatusesResponseDto> {}
