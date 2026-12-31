import { AddRepoFolderCommand } from "@repo/core/modules/repo/commands/add-repo-folder/add-repo-folder.command";
import { AddRepoCommand } from "@repo/core/modules/repo/commands/add-repo/add-repo.command";
import type { AddRepoResponseDto } from "@repo/core/modules/repo/commands/add-repo/add-repo.response.dto";
import { ChooseStartBranchCommand } from "@repo/core/modules/repo/commands/choose-start-branch/choose-start-branch.command";
import { DisconnectRepoCommand } from "@repo/core/modules/repo/commands/disconnect-repo/disconnect-repo.command";
import { FetchAheadCommand } from "@repo/core/modules/repo/commands/fetch-ahead/fetch-ahead.command";
import { GetTaskStartQuery } from "@repo/core/modules/repo/queries/get-task-start/get-task-start.query";
import type { GetTaskStartResponseDto } from "@repo/core/modules/repo/queries/get-task-start/get-task-start.response.dto";
import { ListBranchesQuery } from "@repo/core/modules/repo/queries/list-branches/list-branches.query";
import type { ListBranchesResponseDto } from "@repo/core/modules/repo/queries/list-branches/list-branches.response.dto";
import { ListReposQuery } from "@repo/core/modules/repo/queries/list-repos/list-repos.query";
import type { ListReposResponseDto } from "@repo/core/modules/repo/queries/list-repos/list-repos.response.dto";
import type { AddedRepo, Repo, RepoList } from "@repo/sdk";
import type {
  AddRepoFolderInput,
  BranchList,
  ChooseStartBranchInput,
  DisconnectRepoInput,
  FetchAheadInput,
  ListBranchesInput,
  RepoDone,
  TaskStart,
  TaskStartInput,
} from "@repo/sdk/repo";

export function toListReposQuery(): ListReposQuery {
  return new ListReposQuery();
}

export function toRepoList(list: ListReposResponseDto): RepoList {
  return {
    repos: list.repos.map((repo) => ({
      id: repo.id,
      name: repo.name,
      firstName: repo.firstName,
      root: repo.root,
      startBranch: repo.startBranch && {
        ref: repo.startBranch.ref,
        name: repo.startBranch.name,
      },
    })),
  };
}

export function toAddRepoCommand(): AddRepoCommand {
  return new AddRepoCommand();
}

export function toAddRepoFolderCommand(
  input: AddRepoFolderInput,
): AddRepoFolderCommand {
  return new AddRepoFolderCommand({ path: input.path });
}

export function toAddedRepo(repo: AddRepoResponseDto | null): AddedRepo {
  if (repo === null) return null;
  return {
    id: repo.id,
    name: repo.name,
    firstName: repo.firstName,
    root: repo.root,
    startBranch: repo.startBranch && {
      ref: repo.startBranch.ref,
      name: repo.startBranch.name,
    },
  };
}

export function toRepo(repo: AddRepoResponseDto): Repo {
  return {
    id: repo.id,
    name: repo.name,
    firstName: repo.firstName,
    root: repo.root,
    startBranch: repo.startBranch && {
      ref: repo.startBranch.ref,
      name: repo.startBranch.name,
    },
  };
}

export function toDisconnectRepoCommand(
  input: DisconnectRepoInput,
): DisconnectRepoCommand {
  return new DisconnectRepoCommand({ repoId: input.repoId });
}

export function toListBranchesQuery(
  input: ListBranchesInput,
): ListBranchesQuery {
  return new ListBranchesQuery({ repoId: input.repoId });
}

export function toGetTaskStartQuery(input: TaskStartInput): GetTaskStartQuery {
  return new GetTaskStartQuery({ repoId: input.repoId, taskId: input.taskId });
}

export function toTaskStart(start: GetTaskStartResponseDto): TaskStart {
  return { startRef: start.startRef };
}

export function toBranchList(list: ListBranchesResponseDto): BranchList {
  return {
    branches: list.branches.map((branch) => ({
      ref: branch.ref,
      name: branch.name,
      place: branch.place,
      isDefault: branch.isDefault,
      checkedOut: branch.checkedOut,
    })),
  };
}

export function toChooseStartBranchCommand(
  input: ChooseStartBranchInput,
): ChooseStartBranchCommand {
  return new ChooseStartBranchCommand({
    repoId: input.repoId,
    ref: input.ref,
  });
}

export function toFetchAheadCommand(input: FetchAheadInput): FetchAheadCommand {
  return new FetchAheadCommand({
    repoId: input.repoId,
    startRef: input.startRef,
  });
}

export function toRepoDone(_done: void): RepoDone {
  return null;
}
