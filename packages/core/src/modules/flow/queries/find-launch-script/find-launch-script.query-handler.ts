import { Injectable } from "@nestjs/common";
import { type IQueryHandler, QueryHandler } from "@nestjs/cqrs";
import { FlowService } from "@repo/core/modules/flow/flow.service";
import { FindLaunchScriptQuery } from "@repo/core/modules/flow/queries/find-launch-script/find-launch-script.query";
import type { FindLaunchScriptResponseDto } from "@repo/core/modules/flow/queries/find-launch-script/find-launch-script.response.dto";

@QueryHandler(FindLaunchScriptQuery)
@Injectable()
export class FindLaunchScriptQueryHandler implements IQueryHandler<FindLaunchScriptQuery> {
  public constructor(private readonly flows: FlowService) {}

  public async execute({
    props,
  }: FindLaunchScriptQuery): Promise<FindLaunchScriptResponseDto> {
    return { found: await this.flows.hasLaunchScript(props) };
  }
}
