import { Query } from "@nestjs/cqrs";
import type { GetStoragePoliciesResponseDto } from "@repo/core/modules/insights/queries/get-storage-policies/get-storage-policies.response.dto";

export interface GetStoragePoliciesProps {
  orgId: string;
}

export class GetStoragePoliciesQuery extends Query<GetStoragePoliciesResponseDto> {
  public constructor(public readonly props: GetStoragePoliciesProps) {
    super();
  }
}
