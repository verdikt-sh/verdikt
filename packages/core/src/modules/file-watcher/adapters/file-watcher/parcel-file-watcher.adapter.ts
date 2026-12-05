import { access } from "node:fs/promises";
import { basename, dirname } from "node:path";
import { setTimeout as delay } from "node:timers/promises";

import type {
  FileWatch,
  FileWatcherPort,
  FileWatchInput,
  FileWatchSignal,
} from "@repo/core/modules/file-watcher/adapters/file-watcher/file-watcher.port";
import {
  type ParcelEvent,
  type ParcelSubscription,
  ParcelWatcherClient,
} from "@repo/core/modules/file-watcher/adapters/file-watcher/parcel-watcher.client";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";

const ROOT_GONE_WAIT_MS = 1000;
const ROOT_GONE_SETTLE_MS = 100;
const STOP_LIMIT_MS = 2000;

async function exists(path: string): Promise<boolean> {
  try {
    await access(path);
    return true;
  } catch {
    return false;
  }
}

async function waitAtMost(promise: Promise<void>, ms: number): Promise<void> {
  const timer = new AbortController();
  try {
    await Promise.race([
      promise,
      delay(ms, undefined, { signal: timer.signal }).catch(() => undefined),
    ]);
  } finally {
    timer.abort();
  }
}

class ParcelFileWatch implements FileWatch {
  private subscription: ParcelSubscription | null = null;
  private rootGoneAt: number | null = null;
  private readonly rootGone = Promise.withResolvers<void>();
  private lost = false;
  private stopping: Promise<void> | null = null;

  public constructor(
    private readonly input: FileWatchInput,
    private readonly logger: LoggerPort,
  ) {}

  public readonly receive = (
    error: Error | null,
    events: readonly ParcelEvent[],
  ): void => {
    try {
      this.take(error, events);
    } catch (caught) {
      this.logger.error("a change of a watched folder could not be handled", {
        err: caught,
      });
    }
  };

  public attach(subscription: ParcelSubscription): void {
    this.subscription = subscription;
  }

  public stop(): Promise<void> {
    this.stopping ??= waitAtMost(this.release(), STOP_LIMIT_MS);
    return this.stopping;
  }

  private take(error: Error | null, events: readonly ParcelEvent[]): void {
    const rootGone = events.some(
      (event) => event.type === "delete" && event.path === this.input.folder,
    );
    if (rootGone) {
      this.rootGoneAt ??= Date.now();
      this.rootGone.resolve();
    }
    if (this.stopping !== null || this.lost) {
      return;
    }
    if (rootGone || error !== null) {
      this.lost = true;
      this.signal("lost");
      return;
    }
    if (events.some((event) => this.kept(event.path))) {
      this.signal("changed");
    }
  }

  private kept(path: string): boolean {
    return (
      dirname(path) === this.input.folder && this.input.keep(basename(path))
    );
  }

  private signal(signal: FileWatchSignal): void {
    try {
      this.input.onSignal(signal);
    } catch (error) {
      this.logger.error("a watcher of a folder failed on a change", {
        err: error,
      });
    }
  }

  private async release(): Promise<void> {
    if (this.rootGoneAt === null && !(await exists(this.input.folder))) {
      await waitAtMost(this.rootGone.promise, ROOT_GONE_WAIT_MS);
    }
    if (this.rootGoneAt !== null) {
      await delay(
        Math.max(0, this.rootGoneAt + ROOT_GONE_SETTLE_MS - Date.now()),
      );
    }
    try {
      await this.subscription?.unsubscribe();
    } catch (error) {
      this.logger.warn("a watched folder could not be let go", { err: error });
    }
  }
}

export class ParcelFileWatcherAdapter implements FileWatcherPort {
  public constructor(
    private readonly logger: LoggerPort,
    private readonly client: ParcelWatcherClient = new ParcelWatcherClient(),
  ) {}

  public async watch(input: FileWatchInput): Promise<FileWatch | null> {
    if (!(await exists(input.folder))) {
      return null;
    }
    const watch = new ParcelFileWatch(input, this.logger);
    try {
      watch.attach(await this.client.subscribe(input.folder, watch.receive));
      return watch;
    } catch (error) {
      this.logger.warn("a folder could not be watched", { err: error });
      return null;
    }
  }
}
