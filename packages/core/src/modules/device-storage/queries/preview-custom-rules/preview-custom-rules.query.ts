import { Query } from "@nestjs/cqrs";
import type { NewCustomRule } from "@repo/core/modules/device-storage/domain/storage-choices/storage-choices.types";
import type { PreviewCustomRulesResponseDto } from "@repo/core/modules/device-storage/queries/preview-custom-rules/preview-custom-rules.response.dto";

export interface PreviewCustomRulesProps {
  rules: readonly Omit<NewCustomRule, "id">[];
}

export class PreviewCustomRulesQuery extends Query<PreviewCustomRulesResponseDto> {
  public constructor(public readonly props: PreviewCustomRulesProps) {
    super();
  }
}
