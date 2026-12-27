import type { RepositoryPort } from "@repo/core/libs/ddd/repository.port";
import type { ToolCallAggregate } from "@repo/core/modules/tool/domain/tool-call/tool-call.aggregate";

export const TOOL_CALL_REPOSITORY = Symbol("TOOL_CALL_REPOSITORY");

export interface ToolCallRepositoryPort extends RepositoryPort<ToolCallAggregate> {
  findUnfinished(): Promise<ToolCallAggregate[]>;
  open(call: ToolCallAggregate, kept: number): Promise<void>;
}
