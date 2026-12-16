import {
  Inject,
  Injectable,
  type OnApplicationBootstrap,
} from "@nestjs/common";
import { EventBus } from "@nestjs/cqrs";
import { GitMissingException } from "@repo/core/libs/exceptions/exception";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import { GitService } from "@repo/core/modules/git/git.service";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import {
  REPO_REPOSITORY,
  type RepoRepositoryPort,
} from "@repo/core/modules/repo/database/repo/repo.repository.port";
import { RepoBaseMovedEvent } from "@repo/core/modules/repo/domain/repo/repo-base-moved.event";
import { RepoGoneException } from "@repo/core/modules/repo/domain/repo/repo.exceptions";
import { RepoRemoteDomainService } from "@repo/core/modules/repo/domain/services/repo-remote/repo-remote.domain-service";
import type { WorktreeBase } from "@repo/core/modules/worktree/worktree.service";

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

export interface RepoBase {
  ref: string;
  remote: string;
  branch: string;
  commit: string;
  refFile: string;
}

export interface StartingRef {
  ref: string;
  isBaseRef: boolean;
}

export interface RepoBaseFilesInput {
  root: string;
  commit: string;
  folder: string;
  keep: (path: string) => boolean;
  maxBytes: number;
}

export interface RepoBaseFile {
  path: string;
  text: string;
}

interface BaseFetch {
  after: RepoBase;
  fetched: boolean;
}

export const BASE_FETCH_INTERVAL_MS = 5 * 60 * 1000;

@Injectable()
export class RepoService implements OnApplicationBootstrap {
  private readonly fetchedAt = new Map<string, number>();
  private readonly logger: LoggerPort;

  public constructor(
    @Inject(REPO_REPOSITORY) private readonly repos: RepoRepositoryPort,
    private readonly git: GitService,
    private readonly remotes: RepoRemoteDomainService,
    private readonly clock: ClockService,
    private readonly events: EventBus,
    logging: LoggingService,
  ) {
    this.logger = logging.child({ context: "repo" });
  }

  public async base({
    root,
  }: Pick<RepoView, "root">): Promise<RepoBase | null> {
    const found = await this.unlessGitFails(
      "the base ref of a repo could not be read",
      () => this.git.baseRef(root),
    );
    return found === null
      ? null
      : {
          ref: found.name,
          remote: found.remote,
          branch: found.branch,
          commit: found.commit,
          refFile: found.refFile,
        };
  }

  public baseFiles(input: RepoBaseFilesInput): Promise<RepoBaseFile[] | null> {
    return this.unlessGitFails(
      "the files of a repo's base ref could not be read",
      () => this.git.treeFiles(input),
    );
  }

  public async onApplicationBootstrap(): Promise<void> {
    try {
      for (const repo of await this.all()) {
        this.fetchBase(repo);
      }
    } catch (error) {
      this.logger.error("the repos to fetch at start could not be read", {
        err: error,
      });
    }
  }

  public fetchBase(repo: RepoView): void {
    const now = this.clock.now().getTime();
    const last = this.fetchedAt.get(repo.id) ?? null;
    if (last !== null && now - last < BASE_FETCH_INTERVAL_MS) {
      return;
    }
    this.fetchedAt.set(repo.id, now);
    void this.fetched(repo).catch((error: unknown) => {
      this.logger.warn("the base ref of a repo could not be fetched", {
        err: error,
      });
    });
  }

  public async freshBase(repo: RepoView): Promise<WorktreeBase | null> {
    this.fetchedAt.set(repo.id, this.clock.now().getTime());
    let lastFetchedAt: Date | null = null;
    const fetch = await this.fetchedBase(repo, async (known) => {
      lastFetchedAt = await this.unlessGitFails(
        "when a repo was last fetched could not be read",
        () => this.git.lastFetchedAt(repo.root),
      );
      return this.unlessGitFails(
        "the base ref of a task could not be fetched",
        () =>
          this.git.fetchBranch({
            root: repo.root,
            remote: known.remote,
            branch: known.branch,
          }),
      );
    });
    if (fetch === null) {
      return this.localBase(repo);
    }
    const { after, fetched } = fetch;
    return {
      ref: after.ref,
      commit: after.commit,
      remote: after.remote,
      fetch: fetched ? "fetched" : "failed",
      fetchedAt: fetched ? this.clock.now() : lastFetchedAt,
    };
  }

  public async startingRef({
    root,
  }: Pick<RepoView, "root">): Promise<StartingRef | null> {
    const known = await this.base({ root });
    if (known !== null) {
      return { ref: known.ref, isBaseRef: true };
    }
    const ref = await this.unlessGitFails(
      "the branch checked out in a repo could not be read",
      () => this.git.defaultBase(root),
    );
    return ref === null ? null : { ref, isBaseRef: false };
  }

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

  private async localBase({ root }: RepoView): Promise<WorktreeBase | null> {
    const starting = await this.startingRef({ root });
    const commit =
      starting === null
        ? null
        : await this.unlessGitFails(
            "the commit a new task starts from could not be read",
            () => this.git.commitOf(root, starting.ref),
          );
    return starting === null || commit === null
      ? null
      : {
          ref: starting.ref,
          commit,
          remote: null,
          fetch: null,
          fetchedAt: null,
        };
  }

  private async unlessGitFails<T>(
    message: string,
    read: () => Promise<T | null>,
  ): Promise<T | null> {
    try {
      return await read();
    } catch (error) {
      if (!(error instanceof GitMissingException)) {
        this.logger.warn(message, { err: error });
      }
      return null;
    }
  }

  private async fetched(repo: RepoView): Promise<void> {
    await this.fetchedBase(repo, () => this.git.fetch(repo.root));
  }

  private async fetchedBase(
    repo: RepoView,
    fetch: (known: RepoBase) => Promise<boolean | null>,
  ): Promise<BaseFetch | null> {
    const before = await this.base(repo);
    if (before === null) {
      this.fetchedAt.delete(repo.id);
      return null;
    }
    const fetched = (await fetch(before)) === true;
    const after = fetched ? await this.base(repo) : before;
    if (after?.commit !== before.commit) {
      this.events.publish(new RepoBaseMovedEvent(repo.id));
    }
    return { after: after ?? before, fetched };
  }
}
