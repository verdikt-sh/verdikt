import type { RepositoryPort } from "@repo/core/libs/ddd/repository.port";
import type { LoadMinuteAggregate } from "@repo/core/modules/load/domain/load-minute/load-minute.aggregate";

export const LOAD_MINUTE_REPOSITORY = Symbol("LOAD_MINUTE_REPOSITORY");

export interface LoadMinuteRepositoryPort extends RepositoryPort<LoadMinuteAggregate> {
  findInMinutes(minutes: readonly Date[]): Promise<LoadMinuteAggregate[]>;
  findBetween(from: Date, before: Date): Promise<LoadMinuteAggregate[]>;
  deleteBefore(before: Date): Promise<void>;
}
