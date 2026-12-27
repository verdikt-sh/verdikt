import { access, readdir, realpath, stat } from "node:fs/promises";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";

import {
  type FileWatch,
  type FileWatcherPort,
  type FileWatchInput,
  type FileWatchSignal,
  watchedNameOf,
} from "@repo/core/modules/file-watcher/adapters/file-watcher/file-watcher.port";
import {
  type ParcelEvent,
  type ParcelSubscription,
  ParcelWatcherClient,
} from "@repo/core/modules/file-watcher/adapters/file-watcher/parcel-watcher.client";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";

export const FOLDER_CHECK_MS = 2000;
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

async function isFolder(path: string): Promise<boolean> {
  try {
    return (await stat(path)).isDirectory();
  } catch {
    return false;
  }
}

async function realPathOf(folder: string): Promise<string | null> {
  try {
    return await realpath(folder);
  } catch {
    return null;
  }
}

async function filesUnder(folder: string): Promise<string[]> {
  try {
    const entries = await readdir(folder, {
      recursive: true,
      withFileTypes: true,
    });
    return entries
      .filter((entry) => entry.isFile())
      .map((entry) => join(entry.parentPath, entry.name));
  } catch {
    return [];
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

interface ParcelFileWatchInput {
  asked: string;
  real: FileWatchInput;
  onEnd: (watch: ParcelFileWatch) => void;
}

class ParcelFileWatch implements FileWatch {
  private readonly asked: string;
  private readonly input: FileWatchInput;
  private readonly onEnd: (watch: ParcelFileWatch) => void;
  private subscription: ParcelSubscription | null = null;
  private rootGoneAt: number | null = null;
  private readonly rootGone = Promise.withResolvers<void>();
  private lost = false;
  private away = false;
  private stopping: Promise<void> | null = null;
  private rewatching: Promise<void> = Promise.resolve();

  public constructor(
    { asked, real, onEnd }: ParcelFileWatchInput,
    private readonly logger: LoggerPort,
    private readonly client: ParcelWatcherClient,
  ) {
    this.asked = asked;
    this.input = real;
    this.onEnd = onEnd;
  }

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

  public async checkFolder(): Promise<void> {
    const real = await realPathOf(this.asked);
    if (real === null) {
      this.away = true;
      return;
    }
    if ((this.away || real !== this.input.folder) && this.watching()) {
      this.lose();
    }
  }

  public stop(): Promise<void> {
    this.onEnd(this);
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
      this.lose();
      return;
    }
    if (events.some((event) => this.kept(event.path))) {
      this.signal("changed");
    }
    const created = events
      .filter(
        (event) => event.type === "create" && this.mayHoldWatched(event.path),
      )
      .map((event) => event.path);
    if (created.length > 0) {
      this.queueRewatch(created);
    }
  }

  private queueRewatch(created: readonly string[]): void {
    this.rewatching = this.rewatching
      .then(() => this.rewatch(created))
      .catch((failure: unknown) => {
        this.logger.error(
          "a new subfolder of a watched folder could not be handled",
          { err: failure },
        );
      });
  }

  private watching(): boolean {
    return this.stopping === null && !this.lost;
  }

  private mayHoldWatched(path: string): boolean {
    return watchedNameOf(this.input, join(path, "file")) !== null;
  }

  private async rewatch(created: readonly string[]): Promise<void> {
    const folders = (
      await Promise.all(
        created.map(async (path) => ((await isFolder(path)) ? path : null)),
      )
    ).filter((path) => path !== null);
    if (folders.length === 0 || !this.watching()) {
      return;
    }
    const stale = this.subscription;
    this.subscription = null;
    await this.letGo(stale);
    try {
      this.subscription = await this.client.subscribe(
        this.input.folder,
        this.receive,
      );
    } catch (error) {
      this.logger.warn("a watched folder could not be watched again", {
        err: error,
      });
      if (this.watching()) {
        this.lose();
      }
      return;
    }
    const files = (await Promise.all(folders.map(filesUnder))).flat();
    if (this.watching() && files.some((path) => this.kept(path))) {
      this.signal("changed");
    }
  }

  private kept(path: string): boolean {
    const name = watchedNameOf(this.input, path);
    return name !== null && this.input.keep(name);
  }

  private lose(): void {
    this.lost = true;
    this.onEnd(this);
    this.signal("lost");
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
    await this.rewatching;
    await this.letGo(this.subscription);
  }

  private async letGo(subscription: ParcelSubscription | null): Promise<void> {
    try {
      await subscription?.unsubscribe();
    } catch (error) {
      this.logger.warn("a watched folder could not be let go", { err: error });
    }
  }
}

export class ParcelFileWatcherAdapter implements FileWatcherPort {
  private readonly open = new Set<ParcelFileWatch>();
  private check: ReturnType<typeof setTimeout> | null = null;

  public constructor(
    private readonly logger: LoggerPort,
    private readonly client: ParcelWatcherClient = new ParcelWatcherClient(),
  ) {}

  public async watch(input: FileWatchInput): Promise<FileWatch | null> {
    const folder = await realPathOf(input.folder);
    if (folder === null) {
      return null;
    }
    const watch = new ParcelFileWatch(
      {
        asked: input.folder,
        real: { ...input, folder },
        onEnd: (ended) => {
          this.open.delete(ended);
        },
      },
      this.logger,
      this.client,
    );
    try {
      watch.attach(await this.client.subscribe(folder, watch.receive));
      this.open.add(watch);
      this.checkLater();
      return watch;
    } catch (error) {
      this.logger.warn("a folder could not be watched", { err: error });
      return null;
    }
  }

  private checkLater(): void {
    if (this.open.size === 0 || this.check !== null) {
      return;
    }
    this.check = setTimeout(() => {
      void this.checkFolders();
    }, FOLDER_CHECK_MS);
    this.check.unref();
  }

  private async checkFolders(): Promise<void> {
    await Promise.all([...this.open].map((watch) => watch.checkFolder()));
    this.check = null;
    this.checkLater();
  }
}
