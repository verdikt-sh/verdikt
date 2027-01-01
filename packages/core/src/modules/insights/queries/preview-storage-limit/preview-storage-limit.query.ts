import { Query } from "@nestjs/cqrs";
import type { PreviewStorageLimitResponseDto } from "@repo/core/modules/insights/queries/preview-storage-limit/preview-storage-limit.response.dto";

export interface PreviewStorageLimitProps {
  orgId: string;
  maxBytes: number | null;
}

export class PreviewStorageLimitQuery extends Query<PreviewStorageLimitResponseDto> {
  public constructor(public readonly props: PreviewStorageLimitProps) {
    super();
  }
}
