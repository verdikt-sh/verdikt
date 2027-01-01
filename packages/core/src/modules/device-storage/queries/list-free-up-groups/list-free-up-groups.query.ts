import { Query } from "@nestjs/cqrs";
import type { ListFreeUpGroupsResponseDto } from "@repo/core/modules/device-storage/queries/list-free-up-groups/list-free-up-groups.response.dto";

export class ListFreeUpGroupsQuery extends Query<ListFreeUpGroupsResponseDto> {}
