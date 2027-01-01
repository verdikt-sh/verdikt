import { Query } from "@nestjs/cqrs";
import type { StorageScope } from "@repo/core/modules/device-storage/domain/device-storage/device-storage.catalog";
import type {
  KeepRuleName,
  ScopeChoices,
} from "@repo/core/modules/device-storage/domain/storage-choices/storage-choices.types";
import type { PreviewKeepRuleResponseDto } from "@repo/core/modules/device-storage/queries/preview-keep-rule/preview-keep-rule.response.dto";

export interface PreviewKeepRuleProps {
  scope: StorageScope;
  keep: ScopeChoices["keep"];
  inherit: readonly KeepRuleName[];
}

export class PreviewKeepRuleQuery extends Query<PreviewKeepRuleResponseDto> {
  public constructor(public readonly props: PreviewKeepRuleProps) {
    super();
  }
}
