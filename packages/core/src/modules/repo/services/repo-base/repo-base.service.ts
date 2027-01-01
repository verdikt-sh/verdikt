import { Injectable } from "@nestjs/common";
import { EventBus } from "@nestjs/cqrs";
import { GitMissingException } from "@repo/core/libs/exceptions/exception";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import { GitService } from "@repo/core/modules/git/git.service";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import { RepoBaseMovedEvent } from "@repo/core/modules/repo/domain/repo/repo-base-moved.event";
import type {
  RepoBase,
  RepoView,
} from "@repo/core/modules/repo/domain/repo/repo.types";

const FETCH_INTERVAL_MS = 5 * 60 * 1000;

const FRESH_LIMIT_MS = 90 * 1000;

const ORIGIN = "origin";

const REMOTE_BRANCH = /^refs\/remotes\/(?<remote>[^/]+)\//u;

@Injectable()
export class RepoBaseService {
  private readonly fetchedAt = new Map<string, number>();
  private readonly fetches = new Map<string, Promise<boolean>>();
  private readonly logger: LoggerPort;

  public constructor(
    private readonly git: GitService,
    private readonly clock: ClockService,
    private readonly events: EventBus,
    logging: LoggingService,
  ) {
    this.logger = logging.child({ context: "repo" });
  }

  public async read({
    root,
  }: Pick<RepoView, "root">): Promise<RepoBase | null> {
    try {
      const found = await this.git.baseRef(root);
      return found === null
        ? null
        : { ref: found.name, commit: found.commit, refFile: found.refFile };
    } catch (error) {
      if (!(error instanceof GitMissingException)) {
        this.logger.warn("the base ref of a repo could not be read", {
          err: error,
        });
      }
      return null;
    }
  }

  public fetch(repo: RepoView): void {
    const now = this.clock.now().getTime();
    const last = this.fetchedAt.get(repo.id) ?? null;
    if (last !== null && now - last < FETCH_INTERVAL_MS) {
      return;
    }
    this.fetchedAt.set(repo.id, now);
    void this.fetchedBase(repo);
  }

  public async freshStart(
    repo: RepoView,
    startRef: string | null,
  ): Promise<boolean> {
    const late = Promise.withResolvers<boolean>();
    const timer = this.clock.timer(
      new Date(this.clock.now().getTime() + FRESH_LIMIT_MS),
      () => {
        late.resolve(false);
      },
    );
    try {
      return await Promise.race([
        this.fetchedStart(repo, startRef),
        late.promise,
      ]);
    } finally {
      timer.cancel();
    }
  }

  private async fetchedStart(
    repo: RepoView,
    startRef: string | null,
  ): Promise<boolean> {
    if (startRef === null) {
      return this.fetchedBase(repo);
    }
    const remote = REMOTE_BRANCH.exec(startRef)?.groups?.remote ?? null;
    return remote === null || this.fetching(repo, remote);
  }

  private async fetchedBase(repo: RepoView): Promise<boolean> {
    if ((await this.read(repo)) === null) {
      this.fetchedAt.delete(repo.id);
      return true;
    }
    return this.fetching(repo, ORIGIN);
  }

  private fetching(repo: RepoView, remote: string): Promise<boolean> {
    const key = `${repo.id}/${remote}`;
    const running = this.fetches.get(key) ?? null;
    if (running !== null) {
      return running;
    }
    if (remote === ORIGIN) {
      this.fetchedAt.set(repo.id, this.clock.now().getTime());
    }
    const fetch = this.fetched(repo, remote)
      .catch((error: unknown) => {
        this.logger.warn("a remote of a repo could not be fetched", {
          err: error,
        });
        return false;
      })
      .finally(() => {
        this.fetches.delete(key);
      });
    this.fetches.set(key, fetch);
    return fetch;
  }

  private async fetched(repo: RepoView, remote: string): Promise<boolean> {
    const before = await this.read(repo);
    if (!(await this.git.fetch(repo.root, remote))) {
      return false;
    }
    const after = await this.read(repo);
    if (after?.commit !== before?.commit) {
      this.events.publish(new RepoBaseMovedEvent(repo.id));
    }
    return true;
  }
}
