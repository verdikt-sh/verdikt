import { FindClaudeCodeQuery } from "@repo/core/modules/claude-code/queries/find-claude-code/find-claude-code.query";
import type { FindClaudeCodeResponseDto } from "@repo/core/modules/claude-code/queries/find-claude-code/find-claude-code.response.dto";
import { ListClaudeModelsQuery } from "@repo/core/modules/claude-code/queries/list-claude-models/list-claude-models.query";
import type {
  ClaudeModelResponseDto,
  ListClaudeModelsResponseDto,
} from "@repo/core/modules/claude-code/queries/list-claude-models/list-claude-models.response.dto";
import type { ClaudeCode, ClaudeModel, ClaudeModels } from "@repo/sdk";

export function toFindClaudeCodeQuery(): FindClaudeCodeQuery {
  return new FindClaudeCodeQuery();
}

export function toClaudeCode(found: FindClaudeCodeResponseDto): ClaudeCode {
  return {
    installation:
      found.installation === null
        ? null
        : {
            agent: found.installation.agent,
            path: found.installation.path,
            version: found.installation.version,
          },
  };
}

export function toListClaudeModelsQuery(input: {
  fresh: boolean;
}): ListClaudeModelsQuery {
  return new ListClaudeModelsQuery({ fresh: input.fresh });
}

function toClaudeModel(model: ClaudeModelResponseDto): ClaudeModel {
  return {
    value: model.value,
    displayName: model.displayName,
    description: model.description,
    effortLevels: model.effortLevels,
    supportsFastMode: model.supportsFastMode,
    isDefault: model.isDefault,
    disabled: model.disabled,
    version: model.version,
    older: model.older,
    resolvedModel: model.resolvedModel,
  };
}

export function toClaudeModels(
  listed: ListClaudeModelsResponseDto,
): ClaudeModels {
  return {
    models: listed.models.map(toClaudeModel),
    source: listed.source,
    hooksOff: listed.hooksOff,
  };
}
