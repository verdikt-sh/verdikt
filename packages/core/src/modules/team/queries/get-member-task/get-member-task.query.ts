import { Query } from "@nestjs/cqrs";
import type { GetMemberTaskResponseDto } from "@repo/core/modules/team/queries/get-member-task/get-member-task.response.dto";
import type { BoardSpace } from "@repo/core/modules/team/services/board/board.service";

export interface GetMemberTaskProps {
  taskId: string;
  space: BoardSpace;
}

export class GetMemberTaskQuery extends Query<GetMemberTaskResponseDto | null> {
  public constructor(public readonly props: GetMemberTaskProps) {
    super();
  }
}
