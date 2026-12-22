import { Injectable } from "@nestjs/common";
import { type IQueryHandler, QueryHandler } from "@nestjs/cqrs";
import { GetVariantChangesQuery } from "@repo/core/modules/variant/queries/get-variant-changes/get-variant-changes.query";
import type { GetVariantChangesResponseDto } from "@repo/core/modules/variant/queries/get-variant-changes/get-variant-changes.response.dto";
import { VariantViewService } from "@repo/core/modules/variant/services/variant-view/variant-view.service";

@QueryHandler(GetVariantChangesQuery)
@Injectable()
export class GetVariantChangesQueryHandler implements IQueryHandler<GetVariantChangesQuery> {
  public constructor(private readonly views: VariantViewService) {}

  public execute({
    props,
  }: GetVariantChangesQuery): Promise<GetVariantChangesResponseDto | null> {
    return this.views.changes(props);
  }
}
