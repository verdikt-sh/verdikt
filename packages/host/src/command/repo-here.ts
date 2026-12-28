import { repoOf } from "@repo/host/command/card-runner";
import type { RunnerPlace } from "@repo/host/command/command-plan";
import { mistyped } from "@repo/host/command/command-refusal";
import { quoted, shellWord } from "@repo/host/command/command-text";
import { isInFolderOf } from "@repo/host/command/folder-of-task";
import { liveTasks } from "@repo/host/command/live-tasks";
import type { Repo, Task } from "@repo/sdk";

export function startRefOf(
  { startBranch }: Pick<Repo, "startBranch">,
  asked: string | null,
): string | null {
  return asked ?? startBranch?.ref ?? null;
}

export class RepoHere {
  public constructor(
    private readonly at: Pick<RunnerPlace, "host" | "own" | "cwd" | "names">,
  ) {}

  public async find(): Promise<Repo | null> {
    const { host, own, cwd } = this.at;
    const { repos } = await host.repo.list();
    const under = repoOf(cwd, repos);
    if (under !== null) {
      return repos.find(({ id }) => id === under.id) ?? null;
    }
    return this.ofTaskThat((task) => isInFolderOf(cwd, task), own.taskId);
  }

  public ofTask(taskId: string): Promise<Repo | null> {
    return this.ofTaskThat(({ id }) => id === taskId, null);
  }

  private async ofTaskThat(
    isTheOne: (task: Task) => boolean,
    otherwise: string | null,
  ): Promise<Repo | null> {
    const { host } = this.at;
    const [{ repos }, every] = await Promise.all([
      host.repo.list(),
      liveTasks(host),
    ]);
    const task =
      every.find(isTheOne) ?? every.find(({ id }) => id === otherwise) ?? null;
    const named = repos.filter(({ name }) => name === task?.repoName);
    return named.length === 1 ? (named[0] ?? null) : null;
  }

  public async named(word: string | null, how = "with --repo"): Promise<Repo> {
    if (word === null) {
      const here = await this.find();
      if (here === null) {
        throw mistyped(
          `Say which repo ${how}, or run it inside a repo.`,
          "verdikt repo list",
        );
      }
      return here;
    }
    const { id } = await this.at.names.find("repo", word);
    const { repos } = await this.at.host.repo.list();
    const found = repos.find((repo) => repo.id === id) ?? null;
    if (found === null) {
      throw mistyped(`No repo is named "${word}".`, "verdikt repo list");
    }
    return found;
  }

  public async branch(
    repo: Pick<Repo, "id" | "name">,
    word: string | null,
  ): Promise<string | null> {
    if (word === null) {
      return null;
    }
    const { branches } = await this.at.host.repo.branches({ repoId: repo.id });
    const found =
      branches.find(({ ref }) => ref === word) ??
      branches.find(({ name }) => name === word) ??
      null;
    if (found === null) {
      throw mistyped(
        `The repo ${quoted(repo.name)} has no branch "${word}".`,
        `verdikt repo branches ${shellWord(repo.name)}`,
      );
    }
    return found.ref;
  }
}
