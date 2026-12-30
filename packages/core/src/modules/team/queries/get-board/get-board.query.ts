import { Query } from "@nestjs/cqrs";
import type { GetBoardResponseDto } from "@repo/core/modules/team/queries/get-board/get-board.response.dto";
import type { BoardSpace } from "@repo/core/modules/team/services/board/board.service";

export interface GetBoardProps {
  space: BoardSpace;
}

export class GetBoardQuery extends Query<GetBoardResponseDto> {
  public constructor(
    public readonly props: GetBoardProps = { space: "shown" },
  ) {
    super();
  }
}
