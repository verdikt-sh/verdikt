import { Injectable } from "@nestjs/common";
import { QueryHandler, type IQueryHandler } from "@nestjs/cqrs";
import { GetSendCoverageQuery } from "@repo/core/modules/device-storage/queries/get-send-coverage/get-send-coverage.query";
import type { GetSendCoverageResponseDto } from "@repo/core/modules/device-storage/queries/get-send-coverage/get-send-coverage.response.dto";
import { SendRulesService } from "@repo/core/modules/device-storage/services/send-rules/send-rules.service";

@QueryHandler(GetSendCoverageQuery)
@Injectable()
export class GetSendCoverageQueryHandler implements IQueryHandler<GetSendCoverageQuery> {
  public constructor(private readonly rules: SendRulesService) {}

  public execute({
    props,
  }: GetSendCoverageQuery): Promise<GetSendCoverageResponseDto> {
    return this.rules.coverage(props.orgId);
  }
}
