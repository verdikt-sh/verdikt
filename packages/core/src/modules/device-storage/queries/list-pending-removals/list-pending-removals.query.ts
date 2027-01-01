import { Query } from "@nestjs/cqrs";
import type { ListPendingRemovalsResponseDto } from "@repo/core/modules/device-storage/queries/list-pending-removals/list-pending-removals.response.dto";

export class ListPendingRemovalsQuery extends Query<ListPendingRemovalsResponseDto> {}
