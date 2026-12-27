import { Query } from "@nestjs/cqrs";
import type { ListConversationsHereResponseDto } from "@repo/core/modules/archive/queries/list-conversations-here/list-conversations-here.response.dto";

export class ListConversationsHereQuery extends Query<ListConversationsHereResponseDto> {}
