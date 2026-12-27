import { AddFlowExampleCommand } from "@repo/core/modules/flow/commands/add-flow-example/add-flow-example.command";
import type { AddFlowExampleResponseDto } from "@repo/core/modules/flow/commands/add-flow-example/add-flow-example.response.dto";
import { ListFlowExamplesQuery } from "@repo/core/modules/flow/queries/list-flow-examples/list-flow-examples.query";
import type { ListFlowExamplesResponseDto } from "@repo/core/modules/flow/queries/list-flow-examples/list-flow-examples.response.dto";
import type {
  AddFlowExampleInput,
  FlowExampleAdded,
  FlowExampleList,
  ListFlowExamplesInput,
} from "@repo/sdk";

export function toListFlowExamplesQuery({
  repoId,
}: ListFlowExamplesInput): ListFlowExamplesQuery {
  return new ListFlowExamplesQuery({ repoId });
}

export function toFlowExampleList({
  examples,
}: ListFlowExamplesResponseDto): FlowExampleList {
  return {
    examples: examples.map(({ name, description, taken, files }) => ({
      name,
      description,
      taken,
      files: files.map(({ path, exists }) => ({ path, exists })),
    })),
  };
}

export function toAddFlowExampleCommand({
  repoId,
  name,
}: AddFlowExampleInput): AddFlowExampleCommand {
  return new AddFlowExampleCommand({ repoId, name });
}

export function toFlowExampleAdded({
  id,
}: AddFlowExampleResponseDto): FlowExampleAdded {
  return { id };
}
