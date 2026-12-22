import { Query } from "@nestjs/cqrs";
import type { GetVariantChangesResponseDto } from "@repo/core/modules/variant/queries/get-variant-changes/get-variant-changes.response.dto";
import type { VariantChangesInput } from "@repo/core/modules/variant/services/variant-view/variant-view.service";

export class GetVariantChangesQuery extends Query<GetVariantChangesResponseDto | null> {
  public constructor(public readonly props: VariantChangesInput) {
    super();
  }
}
