import { Query } from "@nestjs/cqrs";
import type { ListToolGroupsResponseDto } from "@repo/core/modules/tool/queries/list-tool-groups/list-tool-groups.response.dto";

export class ListToolGroupsQuery extends Query<ListToolGroupsResponseDto> {}
