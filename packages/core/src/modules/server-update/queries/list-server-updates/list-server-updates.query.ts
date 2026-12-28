import { Query } from "@nestjs/cqrs";
import type { ListServerUpdatesResponseDto } from "@repo/core/modules/server-update/queries/list-server-updates/list-server-updates.response.dto";

export class ListServerUpdatesQuery extends Query<ListServerUpdatesResponseDto> {}
