import type { AggregateID } from "@repo/core/libs/ddd/entity.base";
import type { RepositoryPort } from "@repo/core/libs/ddd/repository.port";
import type { ScriptRunAggregate } from "@repo/core/modules/script/domain/script-run/script-run.aggregate";

export const SCRIPT_RUN_REPOSITORY = Symbol("SCRIPT_RUN_REPOSITORY");

export interface ScriptRunRepositoryPort extends RepositoryPort<ScriptRunAggregate> {
  findWaiting(): Promise<ScriptRunAggregate[]>;
  findRunning(): Promise<ScriptRunAggregate[]>;
  stillRuns(id: AggregateID, at: Date): Promise<void>;
  findByIds(ids: readonly AggregateID[]): Promise<ScriptRunAggregate[]>;
}
