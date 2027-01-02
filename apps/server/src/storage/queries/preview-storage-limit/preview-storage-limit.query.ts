import { Query } from "@nestjs/cqrs";

import type { PreviewStorageLimitResponseDto } from "~/storage/queries/preview-storage-limit/preview-storage-limit.response.dto";

export interface PreviewStorageLimitProps {
  maxBytes: number | null;
}

export class PreviewStorageLimitQuery extends Query<PreviewStorageLimitResponseDto> {
  public constructor(public readonly props: PreviewStorageLimitProps) {
    super();
  }
}
