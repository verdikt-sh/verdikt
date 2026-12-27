import type { GitRepositoryInput } from "@repo/core/modules/git/adapters/git/git.port";

export const GIT_HISTORY_PORT = Symbol("GIT_HISTORY_PORT");

export interface GitFileHistoryInput extends GitRepositoryInput {
  path: string;
  commit: string;
}

export interface GitFileCommit {
  author: string;
  at: Date;
}

export interface GitHistoryPort {
  lastCommitOf(input: GitFileHistoryInput): Promise<GitFileCommit | null>;
}
