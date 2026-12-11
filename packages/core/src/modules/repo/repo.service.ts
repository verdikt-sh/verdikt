import { Inject, Injectable } from "@nestjs/common";
import { GitService } from "@repo/core/modules/git/git.service";
import {
  REPO_REPOSITORY,
  type RepoRepositoryPort,
} from "@repo/core/modules/repo/database/repo/repo.repository.port";
import { RepoGoneException } from "@repo/core/modules/repo/domain/repo/repo.exceptions";
import { RepoRemoteDomainService } from "@repo/core/modules/repo/domain/services/repo-remote/repo-remote.domain-service";

export interface RepoView {
  id: string;
  root: string;
  name: string;
}

export interface RepoIdentity {
  remote: string | null;
  name: string;
}

export interface GitHubFileInRepo {
  root: string;
  path: string;
}

export interface GitHubFileInRepository {
  repository: string;
  path: string;
}

@Injectable()
export class RepoService {
  public constructor(
    @Inject(REPO_REPOSITORY) private readonly repos: RepoRepositoryPort,
    private readonly git: GitService,
    private readonly remotes: RepoRemoteDomainService,
  ) {}

  public async remoteOf({
    root,
  }: Pick<RepoView, "root">): Promise<string | null> {
    const url = await this.git.originUrl(root);
    return url === null ? null : this.remotes.of(url);
  }

  public async remotesOf({ root }: Pick<RepoView, "root">): Promise<string[]> {
    const urls = await this.git.remoteUrls(root);
    return urls.map((url) => this.remotes.of(url) ?? url);
  }

  public async gitHubFileUrlOf({
    root,
    path,
  }: GitHubFileInRepo): Promise<string | null> {
    const [url, base] = await Promise.all([
      this.git.originUrl(root),
      this.git.defaultBase(root),
    ]);
    const remote = url === null ? null : this.remotes.of(url);
    const repository =
      remote === null ? null : this.remotes.gitHubRepositoryOf(remote);
    return repository === null
      ? null
      : this.remotes.gitHubFileUrl({ repository, base, path });
  }

  public gitHubFileUrl({ repository, path }: GitHubFileInRepository): string {
    return this.remotes.gitHubFileUrl({ repository, base: null, path });
  }

  public async get(id: string): Promise<RepoView> {
    const repo = await this.repos.getById(id);
    if (repo === null) {
      throw new RepoGoneException("no repo has this id", {
        metadata: { id },
      });
    }
    return { id: repo.id, root: repo.root, name: repo.name };
  }

  public async matching({
    remote,
    name,
  }: RepoIdentity): Promise<RepoView | null> {
    const repos = await this.all();
    if (remote !== null) {
      const remotes = await Promise.all(
        repos.map((repo) => this.remoteOf(repo).catch(() => null)),
      );
      const byRemote = repos.find((_repo, index) => remotes[index] === remote);
      if (byRemote !== undefined) {
        return byRemote;
      }
    }
    return repos.find((repo) => repo.name === name) ?? null;
  }

  public async all(): Promise<RepoView[]> {
    const repos = await this.repos.findAll();
    return repos.map((repo) => ({
      id: repo.id,
      root: repo.root,
      name: repo.name,
    }));
  }
}
