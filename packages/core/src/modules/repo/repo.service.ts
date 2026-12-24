import {
  Inject,
  Injectable,
  type OnApplicationBootstrap,
} from "@nestjs/common";
import { EventBus } from "@nestjs/cqrs";
import { GitMissingException } from "@repo/core/libs/exceptions/exception";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import {
  type GitCommitFileInput,
  type GitFilesRestoreInput,
  GitService,
  type GitTreeBlob,
} from "@repo/core/modules/git/git.service";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import {
  REPO_REPOSITORY,
  type RepoRepositoryPort,
} from "@repo/core/modules/repo/database/repo/repo.repository.port";
import { RepoBaseMovedEvent } from "@repo/core/modules/repo/domain/repo/repo-base-moved.event";
import type { RepoAggregate } from "@repo/core/modules/repo/domain/repo/repo.aggregate";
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

export interface RepoBase {
  ref: string;
  commit: string;
  refFile: string;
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

export const BASE_FETCH_INTERVAL_MS = 5 * 60 * 1000;

function viewOf({ id, root, name }: RepoAggregate): RepoView {
  return { id, root, name };
}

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
      : { ref: found.name, commit: found.commit, refFile: found.refFile };
  }

  public baseFiles(input: RepoBaseFilesInput): Promise<RepoBaseFile[] | null> {
    return this.unlessGitFails(
      "the files of a repo's base ref could not be read",
      () => this.git.treeFiles(input),
    );
  }

  public async committedFiles({
    root,
    folder,
  }: Pick<
    RepoBaseFilesInput,
    "root" | "folder"
  >): Promise<ReadonlySet<string> | null> {
    const files = await this.baseFiles({
      root,
      folder,
      commit: "HEAD",
      keep: () => true,
      maxBytes: 0,
    });
    if (files !== null) {
      return new Set(files.map(({ path }) => path));
    }
    return (await this.hasNoCommit(root)) ? new Set() : null;
  }

  public baseFile(input: GitCommitFileInput): Promise<GitTreeBlob | null> {
    return this.unlessGitFails(
      "a file of a repo's base ref could not be read",
      () => this.git.treeFile(input),
    );
  }

  public currentBranch({
    root,
  }: Pick<RepoView, "root">): Promise<string | null> {
    return this.unlessGitFails(
      "the branch a repo's checkout is on could not be read",
      () => this.git.currentBranch(root),
    );
  }

  public async restoreFiles(input: GitFilesRestoreInput): Promise<boolean> {
    return (
      (await this.unlessGitFails(
        "files of a repo could not be restored from its base ref",
        () => this.git.restoreFiles(input),
      )) ?? false
    );
  }

  public async onApplicationBootstrap(): Promise<void> {
    try {
      for (const repo of await this.connected()) {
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

  public async get(id: string): Promise<RepoView> {
    const repo = await this.repos.getById(id);
    if (repo === null) {
      throw new RepoGoneException("no repo has this id", {
        metadata: { id },
      });
    }
    return viewOf(repo);
  }

  public async matching(identity: RepoIdentity): Promise<RepoView | null> {
    return (await this.allMatching(identity))[0] ?? null;
  }

  public async onlyMatching(identity: RepoIdentity): Promise<RepoView | null> {
    const [repo, ...others] = await this.allMatching(identity);
    return repo === undefined || others.length > 0 ? null : repo;
  }

  private async allMatching({
    remote,
    name,
  }: RepoIdentity): Promise<RepoView[]> {
    const repos = await this.connected();
    if (remote !== null) {
      const remotes = await Promise.all(
        repos.map((repo) => this.remoteOf(repo).catch(() => null)),
      );
      const byRemote = repos.filter(
        (_repo, index) => remotes[index] === remote,
      );
      if (byRemote.length > 0) {
        return byRemote;
      }
    }
    return repos.filter((repo) => repo.name === name);
  }

  public async connected(): Promise<RepoView[]> {
    const repos = await this.repos.findAll();
    return repos.filter((repo) => repo.isConnected()).map(viewOf);
  }

  public async known(): Promise<RepoView[]> {
    return (await this.repos.findAll()).map(viewOf);
  }

  public async atRoot(root: string): Promise<RepoView | null> {
    const repo = await this.repos.findByRoot(root);
    return repo === null ? null : viewOf(repo);
  }

  private async hasNoCommit(root: string): Promise<boolean> {
    const [head, branch] = await Promise.all([
      this.unlessGitFails("the commit of a repo could not be read", () =>
        this.git.head(root),
      ),
      this.currentBranch({ root }),
    ]);
    return head === null && branch !== null;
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
    const before = await this.base(repo);
    if (before === null) {
      this.fetchedAt.delete(repo.id);
      return;
    }
    if (!(await this.git.fetch(repo.root))) {
      return;
    }
    const after = await this.base(repo);
    if (after?.commit !== before.commit) {
      this.events.publish(new RepoBaseMovedEvent(repo.id));
    }
  }
}
