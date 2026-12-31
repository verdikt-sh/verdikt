import { Query } from "@nestjs/cqrs";

import type { AskedLimitsInput } from "~/storage/domain/storage-policy";
import type { StoredKindName } from "~/storage/domain/stored-kind";
import type { PreviewStoragePolicyResponseDto } from "~/storage/queries/preview-storage-policy/preview-storage-policy.response.dto";

export interface PreviewStoragePolicyProps {
  kind: StoredKindName;
  limits: AskedLimitsInput;
}

export class PreviewStoragePolicyQuery extends Query<PreviewStoragePolicyResponseDto> {
  public constructor(public readonly props: PreviewStoragePolicyProps) {
    super();
  }
}
