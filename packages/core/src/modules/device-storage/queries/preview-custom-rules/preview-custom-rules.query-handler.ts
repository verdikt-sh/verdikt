import { Injectable } from "@nestjs/common";
import { QueryHandler, type IQueryHandler } from "@nestjs/cqrs";
import { PreviewCustomRulesQuery } from "@repo/core/modules/device-storage/queries/preview-custom-rules/preview-custom-rules.query";
import type { PreviewCustomRulesResponseDto } from "@repo/core/modules/device-storage/queries/preview-custom-rules/preview-custom-rules.response.dto";
import { StorageRemovalService } from "@repo/core/modules/device-storage/services/storage-removal/storage-removal.service";

@QueryHandler(PreviewCustomRulesQuery)
@Injectable()
export class PreviewCustomRulesQueryHandler implements IQueryHandler<PreviewCustomRulesQuery> {
  public constructor(private readonly removals: StorageRemovalService) {}

  public execute({
    props,
  }: PreviewCustomRulesQuery): Promise<PreviewCustomRulesResponseDto> {
    return this.removals.previewCustomRules(props.rules);
  }
}
