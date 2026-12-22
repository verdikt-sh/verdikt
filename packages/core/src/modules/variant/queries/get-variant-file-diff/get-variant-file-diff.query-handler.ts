import { Injectable } from "@nestjs/common";
import { type IQueryHandler, QueryHandler } from "@nestjs/cqrs";
import { GetVariantFileDiffQuery } from "@repo/core/modules/variant/queries/get-variant-file-diff/get-variant-file-diff.query";
import type { GetVariantFileDiffResponseDto } from "@repo/core/modules/variant/queries/get-variant-file-diff/get-variant-file-diff.response.dto";
import { VariantViewService } from "@repo/core/modules/variant/services/variant-view/variant-view.service";

@QueryHandler(GetVariantFileDiffQuery)
@Injectable()
export class GetVariantFileDiffQueryHandler implements IQueryHandler<GetVariantFileDiffQuery> {
  public constructor(private readonly views: VariantViewService) {}

  public execute({
    props,
  }: GetVariantFileDiffQuery): Promise<GetVariantFileDiffResponseDto | null> {
    return this.views.fileDiff(props);
  }
}
