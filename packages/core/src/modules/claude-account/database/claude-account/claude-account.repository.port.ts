import type { RepositoryPort } from "@repo/core/libs/ddd/repository.port";
import type { ClaudeAccountAggregate } from "@repo/core/modules/claude-account/domain/claude-account/claude-account.aggregate";

export const CLAUDE_ACCOUNT_REPOSITORY = Symbol("CLAUDE_ACCOUNT_REPOSITORY");

export interface ClaudeAccountRepositoryPort extends RepositoryPort<ClaudeAccountAggregate> {}
