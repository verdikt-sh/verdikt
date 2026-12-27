import { Query } from "@nestjs/cqrs";
import type { ListLastToolCallsResponseDto } from "@repo/core/modules/tool/queries/list-last-tool-calls/list-last-tool-calls.response.dto";

export class ListLastToolCallsQuery extends Query<ListLastToolCallsResponseDto> {}
