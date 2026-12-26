import { AddRepoCommand } from "@repo/core/modules/repo/commands/add-repo/add-repo.command";
import type { AddRepoResponseDto } from "@repo/core/modules/repo/commands/add-repo/add-repo.response.dto";
import { ChooseStartBranchCommand } from "@repo/core/modules/repo/commands/choose-start-branch/choose-start-branch.command";
import { DisconnectRepoCommand } from "@repo/core/modules/repo/commands/disconnect-repo/disconnect-repo.command";
import { OpenAgentFileCommand } from "@repo/core/modules/repo/commands/open-agent-file/open-agent-file.command";
import type { OpenAgentFileResponseDto } from "@repo/core/modules/repo/commands/open-agent-file/open-agent-file.response.dto";
import { ListAgentFilesQuery } from "@repo/core/modules/repo/queries/list-agent-files/list-agent-files.query";
import type { ListAgentFilesResponseDto } from "@repo/core/modules/repo/queries/list-agent-files/list-agent-files.response.dto";
import { ListBranchesQuery } from "@repo/core/modules/repo/queries/list-branches/list-branches.query";
import type { ListBranchesResponseDto } from "@repo/core/modules/repo/queries/list-branches/list-branches.response.dto";
import { ListReposQuery } from "@repo/core/modules/repo/queries/list-repos/list-repos.query";
import type { ListReposResponseDto } from "@repo/core/modules/repo/queries/list-repos/list-repos.response.dto";
import type { AddedRepo, RepoList } from "@repo/sdk";
import type {
  AgentFileOpened,
  AgentFiles,
  AgentFilesInput,
  BranchList,
  ChooseStartBranchInput,
  DisconnectRepoInput,
  ListBranchesInput,
  OpenAgentFileInput,
  RepoDone,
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

export function toRepoDone(_done: void): RepoDone {
  return null;
}

export function toListAgentFilesQuery(
  input: AgentFilesInput,
): ListAgentFilesQuery {
  return new ListAgentFilesQuery({ repoId: input.repoId });
}

export function toAgentFiles(read: ListAgentFilesResponseDto): AgentFiles {
  return {
    files: read.files.map(({ path, lines }) => ({ path, lines })),
  };
}

export function toOpenAgentFileCommand(
  input: OpenAgentFileInput,
): OpenAgentFileCommand {
  return new OpenAgentFileCommand({ repoId: input.repoId, path: input.path });
}

export function toAgentFileOpened(
  opened: OpenAgentFileResponseDto,
): AgentFileOpened {
  return { name: opened.name, shown: opened.shown };
}
