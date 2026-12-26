import { Injectable } from "@nestjs/common";
import { type IQueryHandler, QueryHandler } from "@nestjs/cqrs";
import { GetVariantStepQuery } from "@repo/core/modules/variant/queries/get-variant-step/get-variant-step.query";
import type { GetVariantStepResponseDto } from "@repo/core/modules/variant/queries/get-variant-step/get-variant-step.response.dto";
import { VariantViewService } from "@repo/core/modules/variant/services/variant-view/variant-view.service";

@QueryHandler(GetVariantStepQuery)
@Injectable()
export class GetVariantStepQueryHandler implements IQueryHandler<GetVariantStepQuery> {
  public constructor(private readonly views: VariantViewService) {}

  public execute({
    props,
  }: GetVariantStepQuery): Promise<GetVariantStepResponseDto | null> {
    return this.views.step(props);
  }
}
