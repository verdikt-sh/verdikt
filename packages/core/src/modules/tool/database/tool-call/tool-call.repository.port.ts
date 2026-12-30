import type { RepositoryPort } from "@repo/core/libs/ddd/repository.port";
import type { ToolCallAggregate } from "@repo/core/modules/tool/domain/tool-call/tool-call.aggregate";

export interface ToolCallStep {
  runId: string;
  seq: number;
  attempt: number;
}

export const TOOL_CALL_REPOSITORY = Symbol("TOOL_CALL_REPOSITORY");

export interface ToolCallRepositoryPort extends RepositoryPort<ToolCallAggregate> {
  findUnfinished(): Promise<ToolCallAggregate[]>;
  findOfStep(step: ToolCallStep): Promise<ToolCallAggregate[]>;
  open(call: ToolCallAggregate, kept: number): Promise<void>;
  moveTask(taskId: string, orgId: string | null): Promise<void>;
}
