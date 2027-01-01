import { Injectable } from "@nestjs/common";
import { type IQueryHandler, QueryHandler } from "@nestjs/cqrs";
import { GetStorageInsightsQuery } from "@repo/core/modules/insights/queries/get-storage-insights/get-storage-insights.query";
import type { GetStorageInsightsResponseDto } from "@repo/core/modules/insights/queries/get-storage-insights/get-storage-insights.response.dto";
import { ServerNotAllowedException } from "@repo/core/modules/server/domain/server/server.exceptions";
import { ServerService } from "@repo/core/modules/server/server.service";

@QueryHandler(GetStorageInsightsQuery)
@Injectable()
export class GetStorageInsightsQueryHandler implements IQueryHandler<GetStorageInsightsQuery> {
  public constructor(private readonly server: ServerService) {}

  public execute({
    props,
  }: GetStorageInsightsQuery): Promise<GetStorageInsightsResponseDto> {
    const { orgId, ...filters } = props;
    return this.server.offered.storage({
      needsPolicies: false,
      orgId,
      send: (storage, session) => storage.read(session, filters),
      refusals: {
        forbidden: () =>
          new ServerNotAllowedException("The server no longer allows this"),
      },
    });
  }
}
