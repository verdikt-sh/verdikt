import { Injectable } from "@nestjs/common";
import { type IQueryHandler, QueryHandler } from "@nestjs/cqrs";
import { needsStoragePolicies } from "@repo/core/modules/insights/domain/insights/storage-policies.catalog";
import { PreviewStoragePolicyQuery } from "@repo/core/modules/insights/queries/preview-storage-policy/preview-storage-policy.query";
import type { PreviewStoragePolicyResponseDto } from "@repo/core/modules/insights/queries/preview-storage-policy/preview-storage-policy.response.dto";
import { ServerNotAllowedException } from "@repo/core/modules/server/domain/server/server.exceptions";
import { ServerService } from "@repo/core/modules/server/server.service";

@QueryHandler(PreviewStoragePolicyQuery)
@Injectable()
export class PreviewStoragePolicyQueryHandler implements IQueryHandler<PreviewStoragePolicyQuery> {
  public constructor(private readonly server: ServerService) {}

  public execute({
    props,
  }: PreviewStoragePolicyQuery): Promise<PreviewStoragePolicyResponseDto> {
    const { orgId, ...limits } = props;
    return this.server.offered.storage({
      orgId,
      needsPolicies: needsStoragePolicies(limits),
      send: (storage, session) => storage.previewPolicy(session, limits),
      refusals: {
        forbidden: () =>
          new ServerNotAllowedException("The server no longer allows this"),
      },
    });
  }
}
