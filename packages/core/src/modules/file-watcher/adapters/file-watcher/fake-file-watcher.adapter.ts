import {
  type FileWatch,
  type FileWatcherPort,
  type FileWatchInput,
  type FileWatchSignal,
  watchedNameOf,
} from "@repo/core/modules/file-watcher/adapters/file-watcher/file-watcher.port";

export type FakeFileWatchStep = "watch" | "stop";

export type FakeFileWatchCall = "watch" | "stop" | "stopped";

interface FakeFileWatchHooks {
  broken: () => boolean;
  held: (step: FakeFileWatchStep) => Promise<void>;
  record: (call: FakeFileWatchCall) => void;
  ended: (watch: FakeFileWatch) => void;
}

export class FakeFileWatch implements FileWatch {
  public readonly thrown: unknown[] = [];
  public stopped = false;
  private lost = false;
  private stopping: Promise<void> | null = null;

  public constructor(
    public readonly input: FileWatchInput,
    private readonly hooks: FakeFileWatchHooks,
  ) {}

  public signal(signal: FileWatchSignal): void {
    if (this.stopped || this.lost) {
      return;
    }
    this.lost = signal === "lost";
    try {
      this.input.onSignal(signal);
    } catch (error) {
      this.thrown.push(error);
    }
  }

  public stop(): Promise<void> {
    this.stopping ??= this.release();
    return this.stopping;
  }

  private async release(): Promise<void> {
    this.stopped = true;
    this.hooks.record("stop");
    await this.hooks.held("stop");
    this.hooks.ended(this);
    this.hooks.record("stopped");
    if (this.hooks.broken()) {
      throw new Error("the fake watcher is broken");
    }
  }
}

export class FakeFileWatcherAdapter implements FileWatcherPort {
  public readonly absent = new Set<string>();
  public readonly started: FakeFileWatch[] = [];
  public readonly calls: FakeFileWatchCall[] = [];
  private broken = false;
  private readonly live = new Set<FakeFileWatch>();
  private readonly holds = new Map<FakeFileWatchStep, Promise<void>>();
  private readonly hooks: FakeFileWatchHooks = {
    broken: () => this.broken,
    held: (step) => this.holds.get(step) ?? Promise.resolve(),
    record: (call) => {
      this.calls.push(call);
    },
    ended: (watch) => {
      this.live.delete(watch);
    },
  };

  public get watched(): string[] {
    return [...this.live].map((watch) => watch.input.folder);
  }

  public breakDown(broken: boolean): void {
    this.broken = broken;
  }

  public hold(step: FakeFileWatchStep): () => void {
    const gate = Promise.withResolvers<void>();
    this.holds.set(step, gate.promise);
    return () => {
      if (this.holds.get(step) === gate.promise) {
        this.holds.delete(step);
      }
      gate.resolve();
    };
  }

  public async watch(input: FileWatchInput): Promise<FileWatch | null> {
    if (this.broken) {
      throw new Error("the fake watcher is broken");
    }
    if (this.absent.has(input.folder)) {
      return null;
    }
    const watch = new FakeFileWatch(input, this.hooks);
    this.started.push(watch);
    this.live.add(watch);
    this.calls.push("watch");
    await this.hooks.held("watch");
    return watch;
  }

  public write(path: string): void {
    for (const watch of this.live) {
      const name = watchedNameOf(watch.input, path);
      if (name !== null && watch.input.keep(name)) {
        watch.signal("changed");
      }
    }
  }

  public remove(folder: string): void {
    this.absent.add(folder);
    this.emit(folder, "lost");
  }

  public emit(folder: string, signal: FileWatchSignal): void {
    for (const watch of this.watchesOf(folder)) {
      watch.signal(signal);
    }
  }

  private watchesOf(folder: string): FakeFileWatch[] {
    return [...this.live].filter((watch) => watch.input.folder === folder);
  }
}
