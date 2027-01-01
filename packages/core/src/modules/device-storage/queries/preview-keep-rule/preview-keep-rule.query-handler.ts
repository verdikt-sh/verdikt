import { Injectable } from "@nestjs/common";
import { QueryHandler, type IQueryHandler } from "@nestjs/cqrs";
import { PreviewKeepRuleQuery } from "@repo/core/modules/device-storage/queries/preview-keep-rule/preview-keep-rule.query";
import type { PreviewKeepRuleResponseDto } from "@repo/core/modules/device-storage/queries/preview-keep-rule/preview-keep-rule.response.dto";
import { StorageRemovalService } from "@repo/core/modules/device-storage/services/storage-removal/storage-removal.service";

@QueryHandler(PreviewKeepRuleQuery)
@Injectable()
export class PreviewKeepRuleQueryHandler implements IQueryHandler<PreviewKeepRuleQuery> {
  public constructor(private readonly removals: StorageRemovalService) {}

  public execute({
    props,
  }: PreviewKeepRuleQuery): Promise<PreviewKeepRuleResponseDto> {
    return this.removals.previewRule(props);
  }
}
