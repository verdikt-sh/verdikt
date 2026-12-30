import type { RepositoryPort } from "@repo/core/libs/ddd/repository.port";
import type { FlowRunAggregate } from "@repo/core/modules/flow/domain/flow-run/flow-run.aggregate";
import type { FlowRef } from "@repo/core/modules/flow/domain/flow/flow.types";

export type FlowRunTasksKept = (
  taskIds: readonly string[],
) => Promise<ReadonlySet<string>>;

export const FLOW_RUN_REPOSITORY = Symbol("FLOW_RUN_REPOSITORY");

export interface FlowRunRepositoryPort extends RepositoryPort<FlowRunAggregate> {
  bySessionId(sessionId: string): Promise<FlowRunAggregate | null>;
  bySessionIds(sessionIds: readonly string[]): Promise<FlowRunAggregate[]>;
  unfinished(): Promise<FlowRunAggregate[]>;
  ofTasks(taskIds: readonly string[]): Promise<FlowRunAggregate[]>;
  latestOf(
    ref: FlowRef,
    keptOf: FlowRunTasksKept,
  ): Promise<FlowRunAggregate | null>;
  childrenOf(runIds: readonly string[]): Promise<FlowRunAggregate[]>;
  byIds(runIds: readonly string[]): Promise<FlowRunAggregate[]>;
  recordedAfter(page: {
    id: string;
    count: number;
  }): Promise<FlowRunAggregate[]>;
  saveSnapshot(run: FlowRunAggregate): Promise<void>;
  hideStoredSecrets(): Promise<void>;
}
