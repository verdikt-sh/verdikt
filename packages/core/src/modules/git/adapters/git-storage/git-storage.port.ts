import type { GitRepositoryInput } from "@repo/core/modules/git/adapters/git/git.port";

export const GIT_STORAGE_PORT = Symbol("GIT_STORAGE_PORT");

export interface GitRefSizesInput extends GitRepositoryInput {
  prefix: string;
}

export interface GitRefSize {
  ref: string;
  bytes: number;
  files: number;
  at: number;
}

export interface GitStoragePort {
  refSizes(input: GitRefSizesInput): Promise<GitRefSize[] | null>;
}
