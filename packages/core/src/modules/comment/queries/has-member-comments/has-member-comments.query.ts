import { Query } from "@nestjs/cqrs";
import type { HasMemberCommentsResponseDto } from "@repo/core/modules/comment/queries/has-member-comments/has-member-comments.response.dto";

export interface HasMemberCommentsProps {
  taskId: string;
}

export class HasMemberCommentsQuery extends Query<HasMemberCommentsResponseDto> {
  public constructor(public readonly props: HasMemberCommentsProps) {
    super();
  }
}
