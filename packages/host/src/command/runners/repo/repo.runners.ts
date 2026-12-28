import type { RunnersOf } from "@repo/host/command/command-plan";
import { RepoAddRunner } from "@repo/host/command/runners/repo/repo-add.runner";
import { RepoBranchesRunner } from "@repo/host/command/runners/repo/repo-branches.runner";
import { RepoDisconnectRunner } from "@repo/host/command/runners/repo/repo-disconnect.runner";
import { RepoListRunner } from "@repo/host/command/runners/repo/repo-list.runner";
import { RepoStartFromRunner } from "@repo/host/command/runners/repo/repo-start-from.runner";

export const repoRunners: RunnersOf<"repo"> = {
  "repo list": new RepoListRunner(),
  "repo add": new RepoAddRunner(),
  "repo disconnect": new RepoDisconnectRunner(),
  "repo branches": new RepoBranchesRunner(),
  "repo start-from": new RepoStartFromRunner(),
};
