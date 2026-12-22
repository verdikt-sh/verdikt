import { Query } from "@nestjs/cqrs";
import type { GetVariantFileDiffResponseDto } from "@repo/core/modules/variant/queries/get-variant-file-diff/get-variant-file-diff.response.dto";
import type { VariantFileDiffInput } from "@repo/core/modules/variant/services/variant-view/variant-view.service";

export class GetVariantFileDiffQuery extends Query<GetVariantFileDiffResponseDto | null> {
  public constructor(public readonly props: VariantFileDiffInput) {
    super();
  }
}
