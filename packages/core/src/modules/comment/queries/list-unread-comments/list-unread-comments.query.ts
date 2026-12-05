import { Query } from "@nestjs/cqrs";
import type { ListUnreadCommentsResponseDto } from "@repo/core/modules/comment/queries/list-unread-comments/list-unread-comments.response.dto";

export class ListUnreadCommentsQuery extends Query<ListUnreadCommentsResponseDto> {}
