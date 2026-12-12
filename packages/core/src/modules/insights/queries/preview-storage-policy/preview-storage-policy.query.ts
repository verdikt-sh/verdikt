import { Query } from "@nestjs/cqrs";
import type { StoragePolicyLimits } from "@repo/core/modules/insights/domain/insights/insights.types";
import type { PreviewStoragePolicyResponseDto } from "@repo/core/modules/insights/queries/preview-storage-policy/preview-storage-policy.response.dto";

export interface PreviewStoragePolicyProps extends StoragePolicyLimits {
  orgId: string;
}

export class PreviewStoragePolicyQuery extends Query<PreviewStoragePolicyResponseDto> {
  public constructor(public readonly props: PreviewStoragePolicyProps) {
    super();
  }
}
