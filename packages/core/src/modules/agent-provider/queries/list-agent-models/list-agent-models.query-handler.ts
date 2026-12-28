import { Injectable } from "@nestjs/common";
import { type IQueryHandler, QueryHandler } from "@nestjs/cqrs";
import { AgentProviderService } from "@repo/core/modules/agent-provider/agent-provider.service";
import { ListAgentModelsQuery } from "@repo/core/modules/agent-provider/queries/list-agent-models/list-agent-models.query";
import type { ListAgentModelsResponseDto } from "@repo/core/modules/agent-provider/queries/list-agent-models/list-agent-models.response.dto";

const NO_MODELS: ListAgentModelsResponseDto = {
  models: [],
  complete: false,
  hooksOff: false,
};

@QueryHandler(ListAgentModelsQuery)
@Injectable()
export class ListAgentModelsQueryHandler implements IQueryHandler<ListAgentModelsQuery> {
  public constructor(private readonly agents: AgentProviderService) {}

  public async execute({
    props,
  }: ListAgentModelsQuery): Promise<ListAgentModelsResponseDto> {
    const { models: listed } = this.agents.get(props.agent);
    if (listed === null) {
      return NO_MODELS;
    }
    const { models, complete, hooksOff } = await listed.list({
      fresh: props.fresh,
    });
    return {
      models: models.map((model) => ({
        value: model.value,
        displayName: model.displayName,
        description: model.description,
        effortLevels: [...model.effortLevels],
        supportsFastMode: model.supportsFastMode,
        isDefault: model.isDefault,
        disabled: model.disabled,
        version: model.version,
        older: model.older,
        resolvedModel: model.resolvedModel,
      })),
      complete,
      hooksOff,
    };
  }
}
