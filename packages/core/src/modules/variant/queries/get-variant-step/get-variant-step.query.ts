import { Query } from "@nestjs/cqrs";
import type { GetVariantStepResponseDto } from "@repo/core/modules/variant/queries/get-variant-step/get-variant-step.response.dto";
import type { VariantStepInput } from "@repo/core/modules/variant/services/variant-view/variant-view.service";

export class GetVariantStepQuery extends Query<GetVariantStepResponseDto | null> {
  public constructor(public readonly props: VariantStepInput) {
    super();
  }
}
