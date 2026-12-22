import { Injectable } from "@nestjs/common";
import { type IQueryHandler, QueryHandler } from "@nestjs/cqrs";
import { GetVariantCompareQuery } from "@repo/core/modules/variant/queries/get-variant-compare/get-variant-compare.query";
import type { GetVariantCompareResponseDto } from "@repo/core/modules/variant/queries/get-variant-compare/get-variant-compare.response.dto";
import { VariantViewService } from "@repo/core/modules/variant/services/variant-view/variant-view.service";

@QueryHandler(GetVariantCompareQuery)
@Injectable()
export class GetVariantCompareQueryHandler implements IQueryHandler<GetVariantCompareQuery> {
  public constructor(private readonly views: VariantViewService) {}

  public execute({
    props,
  }: GetVariantCompareQuery): Promise<GetVariantCompareResponseDto | null> {
    return this.views.compare(props);
  }
}
