export interface CommandWrite {
  readonly modules: string[];
}

export interface WatchWritesOptions {
  readonly signal?: AbortSignal | undefined;
}

interface Watcher {
  readonly modules: Set<string>;
  wake: PromiseWithResolvers<void>;
}

export class CommandWrites {
  private readonly watchers = new Set<Watcher>();

  public wrote(modules: Iterable<string>): void {
    const written = [...modules];
    if (written.length === 0) {
      return;
    }
    for (const watcher of this.watchers) {
      for (const module of written) {
        watcher.modules.add(module);
      }
      watcher.wake.resolve();
    }
  }

  public watch({ signal }: WatchWritesOptions): AsyncGenerator<CommandWrite> {
    const watcher: Watcher = {
      modules: new Set(),
      wake: Promise.withResolvers<void>(),
    };
    this.watchers.add(watcher);
    return this.told(watcher, signal);
  }

  private sleepAgain(watcher: Watcher): void {
    watcher.wake = Promise.withResolvers<void>();
  }

  private async *told(
    watcher: Watcher,
    signal: AbortSignal | undefined,
  ): AsyncGenerator<CommandWrite> {
    const leave = (): void => {
      watcher.wake.resolve();
    };
    signal?.addEventListener("abort", leave, { once: true });
    const isLeft = (): boolean => signal?.aborted === true;
    try {
      while (!isLeft()) {
        if (watcher.modules.size === 0) {
          const { wake } = watcher;
          await wake.promise;
          this.sleepAgain(watcher);
          continue;
        }
        const modules = [...watcher.modules];
        watcher.modules.clear();
        yield { modules };
      }
    } finally {
      signal?.removeEventListener("abort", leave);
      this.watchers.delete(watcher);
    }
  }
}
