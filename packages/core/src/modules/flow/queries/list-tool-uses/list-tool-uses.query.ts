import { Query } from "@nestjs/cqrs";
import type { ToolUsesResponseDto } from "@repo/core/modules/flow/queries/list-tool-uses/list-tool-uses.response.dto";

export class ListToolUsesQuery extends Query<ToolUsesResponseDto> {}
