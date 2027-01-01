import { Injectable } from "@nestjs/common";
import { type IQueryHandler, QueryHandler } from "@nestjs/cqrs";
import { GetStoragePoliciesQuery } from "@repo/core/modules/insights/queries/get-storage-policies/get-storage-policies.query";
import type { GetStoragePoliciesResponseDto } from "@repo/core/modules/insights/queries/get-storage-policies/get-storage-policies.response.dto";
import { ServerService } from "@repo/core/modules/server/server.service";

@QueryHandler(GetStoragePoliciesQuery)
@Injectable()
export class GetStoragePoliciesQueryHandler implements IQueryHandler<GetStoragePoliciesQuery> {
  public constructor(private readonly server: ServerService) {}

  public execute({
    props,
  }: GetStoragePoliciesQuery): Promise<GetStoragePoliciesResponseDto> {
    return this.server.offered.storage({
      orgId: props.orgId,
      needsPolicies: true,
      send: (storage, session) => storage.policies(session),
      refusals: {},
    });
  }
}
