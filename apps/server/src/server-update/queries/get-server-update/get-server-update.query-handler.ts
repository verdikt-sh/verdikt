import { Injectable } from "@nestjs/common";
import { type IQueryHandler, QueryHandler } from "@nestjs/cqrs";

import { GetServerUpdateQuery } from "~/server-update/queries/get-server-update/get-server-update.query";
import type { GetServerUpdateResponseDto } from "~/server-update/queries/get-server-update/get-server-update.response.dto";
import { ServerUpdateService } from "~/server-update/server-update.service";

@QueryHandler(GetServerUpdateQuery)
@Injectable()
export class GetServerUpdateQueryHandler implements IQueryHandler<GetServerUpdateQuery> {
  public constructor(private readonly updates: ServerUpdateService) {}

  public execute(
    _query: GetServerUpdateQuery,
  ): Promise<GetServerUpdateResponseDto> {
    return this.updates.read();
  }
}
