import { Injectable } from "@nestjs/common";
import { type IQueryHandler, QueryHandler } from "@nestjs/cqrs";
import { PreviewStorageLimitQuery } from "@repo/core/modules/insights/queries/preview-storage-limit/preview-storage-limit.query";
import type { PreviewStorageLimitResponseDto } from "@repo/core/modules/insights/queries/preview-storage-limit/preview-storage-limit.response.dto";
import { ServerNotAllowedException } from "@repo/core/modules/server/domain/server/server.exceptions";
import { ServerService } from "@repo/core/modules/server/server.service";

@QueryHandler(PreviewStorageLimitQuery)
@Injectable()
export class PreviewStorageLimitQueryHandler implements IQueryHandler<PreviewStorageLimitQuery> {
  public constructor(private readonly server: ServerService) {}

  public execute({
    props: { orgId, maxBytes },
  }: PreviewStorageLimitQuery): Promise<PreviewStorageLimitResponseDto> {
    return this.server.offered.storage({
      orgId,
      needsPolicies: true,
      send: (storage, session) => storage.previewLimit(session, maxBytes),
      refusals: {
        forbidden: () =>
          new ServerNotAllowedException("The server no longer allows this"),
      },
    });
  }
}
