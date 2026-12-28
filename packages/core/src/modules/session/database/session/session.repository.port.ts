import type { AggregateID } from "@repo/core/libs/ddd/entity.base";
import type { RepositoryPort } from "@repo/core/libs/ddd/repository.port";
import type { SessionAggregate } from "@repo/core/modules/session/domain/session/session.aggregate";

export const SESSION_REPOSITORY = Symbol("SESSION_REPOSITORY");

export interface SessionRepositoryPort extends RepositoryPort<SessionAggregate> {
  findByTasks(taskIds: readonly string[]): Promise<SessionAggregate[]>;
  findEveryByTasks(taskIds: readonly string[]): Promise<SessionAggregate[]>;
  findByIds(ids: readonly AggregateID[]): Promise<SessionAggregate[]>;
  findByConversations(
    conversationIds: readonly string[],
  ): Promise<SessionAggregate[]>;
  findArchived(): Promise<SessionAggregate[]>;
  findNeverStarted(): Promise<SessionAggregate[]>;
  turnEveryOff(at: Date): Promise<void>;
}
