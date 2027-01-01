import { Injectable } from "@nestjs/common";
import { EventBus } from "@nestjs/cqrs";
import { GitMissingException } from "@repo/core/libs/exceptions/exception";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import {
  type GitFetchOutcome,
  GitService,
} from "@repo/core/modules/git/git.service";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import { RepoBaseMovedEvent } from "@repo/core/modules/repo/domain/repo/repo-base-moved.event";
import type {
  RepoBase,
  RepoView,
} from "@repo/core/modules/repo/domain/repo/repo.types";

const FETCH_INTERVAL_MS = 5 * 60 * 1000;

const FRESH_LIMIT_MS = 90 * 1000;

const SILENT_LIMIT_MS = 5 * 1000;

const SILENT_AFTER_MS = 30 * 1000;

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
  private readonly silent = new Set<string>();
  private readonly heardAt = new Map<string, number>();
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
    const remote = remoteOf(startRef);
    if (remote === null) {
      return;
    }
    const waited = Promise.withResolvers<void>();
    const timer = this.waitedFor(keyOf(repo, remote), waited.resolve);
    try {
      await Promise.race([this.fetchedStart(repo, startRef), waited.promise]);
    } finally {
      timer.cancel();
    }
  }

  private waitedFor(key: string, over: () => void): { cancel: () => void } {
    const from = this.clock.now().getTime();
    const full = this.clock.timer(new Date(from + FRESH_LIMIT_MS), over);
    if (!this.silent.has(key)) {
      return full;
    }
    const short = this.clock.timer(new Date(from + SILENT_LIMIT_MS), () => {
      if (this.silent.has(key)) {
        over();
      }
    });
    return {
      cancel: () => {
        full.cancel();
        short.cancel();
      },
    };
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
    if (!this.isAheadDue(key)) {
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

  private isAheadDue(key: string): boolean {
    const useful = { key, ms: FETCHED_AHEAD_FOR_MS };
    if (this.silent.has(key)) {
      return !this.aheads.has(key) || !this.isWithin(this.aheadSince, useful);
    }
    return (
      !this.aheads.has(key) &&
      !this.fetches.has(key) &&
      !this.isWithin(this.aheadFailedAt, {
        key,
        ms: NOT_AHEAD_AFTER_A_FAILURE_MS,
      })
    );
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
    const joined = this.silent.has(key) ? null : this.fetches.get(key);
    const own =
      joined ?? this.running(this.fetches, { repo, remote, unattended: false });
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
    const startedAt = this.clock.now().getTime();
    if (fetch.remote === ORIGIN) {
      this.fetchedAt.set(repo.id, startedAt);
    }
    const succeeded = this.fetched(repo, {
      ...fetch,
      onHeard: () => {
        this.hear(key);
      },
    })
      .catch((error: unknown) => {
        this.logger.warn("a remote of a repo could not be fetched", {
          err: error,
        });
        return "failed" as const;
      })
      .then((outcome) => {
        if (fetches.get(key) === succeeded) {
          fetches.delete(key);
        }
        this.judge(key, { outcome, startedAt });
        return outcome === "done";
      });
    fetches.set(key, succeeded);
    return succeeded;
  }

  private hear(key: string): void {
    this.heardAt.set(key, this.clock.now().getTime());
    this.silent.delete(key);
  }

  private judge(
    key: string,
    { outcome, startedAt }: { outcome: GitFetchOutcome; startedAt: number },
  ): void {
    const isLong = this.clock.now().getTime() - startedAt >= SILENT_AFTER_MS;
    if (outcome !== "unheard" || !isLong) {
      this.hear(key);
    } else if ((this.heardAt.get(key) ?? 0) <= startedAt) {
      this.silent.add(key);
    }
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
    fetch: { remote: string; unattended: boolean; onHeard: () => void },
  ): Promise<GitFetchOutcome> {
    const before = await this.read(repo);
    const outcome = await this.git.fetch(repo.root, fetch);
    if (outcome !== "done") {
      return outcome;
    }
    const after = await this.read(repo);
    if (after?.commit !== before?.commit) {
      this.events.publish(new RepoBaseMovedEvent(repo.id));
    }
    return outcome;
  }
}
