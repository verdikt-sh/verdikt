import { Injectable } from "@nestjs/common";
import { type IQueryHandler, QueryHandler } from "@nestjs/cqrs";
import { GetStorageBreakdownQuery } from "@repo/core/modules/insights/queries/get-storage-breakdown/get-storage-breakdown.query";
import type { GetStorageBreakdownResponseDto } from "@repo/core/modules/insights/queries/get-storage-breakdown/get-storage-breakdown.response.dto";
import { ServerNotAllowedException } from "@repo/core/modules/server/domain/server/server.exceptions";
import { ServerService } from "@repo/core/modules/server/server.service";

@QueryHandler(GetStorageBreakdownQuery)
@Injectable()
export class GetStorageBreakdownQueryHandler implements IQueryHandler<GetStorageBreakdownQuery> {
  public constructor(private readonly server: ServerService) {}

  public execute({
    props,
  }: GetStorageBreakdownQuery): Promise<GetStorageBreakdownResponseDto> {
    return this.server.offered.storage({
      orgId: props.orgId,
      needsPolicies: true,
      send: (storage, session) => storage.breakdown(session),
      refusals: {
        forbidden: () =>
          new ServerNotAllowedException("The server no longer allows this"),
      },
    });
  }
}
