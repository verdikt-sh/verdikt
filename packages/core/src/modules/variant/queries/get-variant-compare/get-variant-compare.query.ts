import { Query } from "@nestjs/cqrs";
import type { GetVariantCompareResponseDto } from "@repo/core/modules/variant/queries/get-variant-compare/get-variant-compare.response.dto";
import type { VariantCompareInput } from "@repo/core/modules/variant/services/variant-view/variant-view.service";

export class GetVariantCompareQuery extends Query<GetVariantCompareResponseDto | null> {
  public constructor(public readonly props: VariantCompareInput) {
    super();
  }
}
