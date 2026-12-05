import { Query } from "@nestjs/cqrs";
import type { ListTaskPanelsResponseDto } from "@repo/core/modules/task-panel/queries/list-task-panels/list-task-panels.response.dto";

export class ListTaskPanelsQuery extends Query<ListTaskPanelsResponseDto> {}
