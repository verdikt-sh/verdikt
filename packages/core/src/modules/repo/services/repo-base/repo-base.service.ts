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

const FETCHED_AHEAD_FOR_MS = 10 * 1000;

const NOT_AHEAD_AFTER_A_FAILURE_MS = 5 * 60 * 1000;

const ORIGIN = "origin";

const REMOTE_BRANCH = /^refs\/remotes\/(?<remote>[^/]+)\//u;

function remoteOf(startRef: string | null): string | null {
  return startRef === null
    ? ORIGIN
    : (REMOTE_BRANCH.exec(startRef)?.groups?.remote ?? null);
}

function keyOf(repo: RepoView, remote: string): string {
  return `${repo.id}/${remote}`;
}

@Injectable()
export class RepoBaseService {
  private readonly fetchedAt = new Map<string, number>();
  private readonly fetches = new Map<string, Promise<boolean>>();
  private readonly aheads = new Map<string, Promise<boolean>>();
  private readonly aheadSince = new Map<string, number>();
  private readonly aheadAt = new Map<string, number>();
  private readonly aheadFailedAt = new Map<string, number>();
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

  public fetchAhead(repo: RepoView, startRef: string | null): void {
    void this.fetchedAhead(repo, startRef);
  }

  public async freshStart(
    repo: RepoView,
    startRef: string | null,
  ): Promise<void> {
    const late = Promise.withResolvers<void>();
    const timer = this.clock.timer(
      new Date(this.clock.now().getTime() + FRESH_LIMIT_MS),
      late.resolve,
    );
    try {
      await Promise.race([this.fetchedStart(repo, startRef), late.promise]);
    } finally {
      timer.cancel();
    }
  }

  private async fetchedStart(
    repo: RepoView,
    startRef: string | null,
  ): Promise<void> {
    const remote = remoteOf(startRef);
    if (
      remote === null ||
      this.isWithin(this.aheadAt, {
        key: keyOf(repo, remote),
        ms: FETCHED_AHEAD_FOR_MS,
      })
    ) {
      return;
    }
    if (startRef === null) {
      await this.fetchedBase(repo);
      return;
    }
    await this.fetchedForTask(repo, remote);
  }

  private async fetchedAhead(
    repo: RepoView,
    startRef: string | null,
  ): Promise<void> {
    const remote = remoteOf(startRef);
    if (
      remote === null ||
      (startRef === null && (await this.read(repo)) === null)
    ) {
      return;
    }
    const key = keyOf(repo, remote);
    if (
      this.aheads.has(key) ||
      this.fetches.has(key) ||
      this.isWithin(this.aheadFailedAt, {
        key,
        ms: NOT_AHEAD_AFTER_A_FAILURE_MS,
      })
    ) {
      return;
    }
    const startedAt = this.clock.now().getTime();
    this.aheadSince.set(key, startedAt);
    const succeeded = await this.running(this.aheads, {
      repo,
      remote,
      unattended: true,
    });
    (succeeded ? this.aheadAt : this.aheadFailedAt).set(key, startedAt);
  }

  private async fetchedBase(repo: RepoView): Promise<void> {
    if ((await this.read(repo)) === null) {
      this.fetchedAt.delete(repo.id);
      return;
    }
    await this.fetchedForTask(repo, ORIGIN);
  }

  private async fetchedForTask(repo: RepoView, remote: string): Promise<void> {
    const key = keyOf(repo, remote);
    const ahead = this.isWithin(this.aheadSince, {
      key,
      ms: FETCHED_AHEAD_FOR_MS,
    })
      ? (this.aheads.get(key) ?? null)
      : null;
    const own =
      this.fetches.get(key) ??
      this.running(this.fetches, { repo, remote, unattended: false });
    if (ahead === null) {
      await own;
      return;
    }
    if (!(await Promise.race([ahead, own]))) {
      await Promise.all([ahead, own]);
    }
  }

  private running(
    fetches: Map<string, Promise<boolean>>,
    { repo, ...fetch }: { repo: RepoView; remote: string; unattended: boolean },
  ): Promise<boolean> {
    const key = keyOf(repo, fetch.remote);
    if (fetch.remote === ORIGIN) {
      this.fetchedAt.set(repo.id, this.clock.now().getTime());
    }
    const succeeded = this.fetched(repo, fetch)
      .catch((error: unknown) => {
        this.logger.warn("a remote of a repo could not be fetched", {
          err: error,
        });
        return false;
      })
      .finally(() => {
        fetches.delete(key);
      });
    fetches.set(key, succeeded);
    return succeeded;
  }

  private isWithin(
    instants: ReadonlyMap<string, number>,
    { key, ms }: { key: string; ms: number },
  ): boolean {
    const at = instants.get(key) ?? null;
    const age = at === null ? ms : this.clock.now().getTime() - at;
    return age >= 0 && age < ms;
  }

  private async fetched(
    repo: RepoView,
    fetch: { remote: string; unattended: boolean },
  ): Promise<boolean> {
    const before = await this.read(repo);
    if (!(await this.git.fetch(repo.root, fetch))) {
      return false;
    }
    const after = await this.read(repo);
    if (after?.commit !== before?.commit) {
      this.events.publish(new RepoBaseMovedEvent(repo.id));
    }
    return true;
  }
}
