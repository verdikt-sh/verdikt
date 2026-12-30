import { Injectable } from "@nestjs/common";
import { type IQueryHandler, QueryHandler } from "@nestjs/cqrs";
import { GetBoardQuery } from "@repo/core/modules/team/queries/get-board/get-board.query";
import type { GetBoardResponseDto } from "@repo/core/modules/team/queries/get-board/get-board.response.dto";
import { BoardService } from "@repo/core/modules/team/services/board/board.service";

@QueryHandler(GetBoardQuery)
@Injectable()
export class GetBoardQueryHandler implements IQueryHandler<GetBoardQuery> {
  public constructor(private readonly board: BoardService) {}

  public execute({ props }: GetBoardQuery): Promise<GetBoardResponseDto> {
    return this.board.board(props.space);
  }
}
