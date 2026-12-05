import { Query } from "@nestjs/cqrs";
import type { ListFlowGroupsResponseDto } from "@repo/core/modules/flow/queries/list-flow-groups/list-flow-groups.response.dto";

export class ListFlowGroupsQuery extends Query<ListFlowGroupsResponseDto> {}
