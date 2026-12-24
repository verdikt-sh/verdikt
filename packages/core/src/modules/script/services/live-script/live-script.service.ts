import { Injectable } from "@nestjs/common";

export interface LiveScript {
  id: string;
  taskId: string;
  script: string;
}

export interface LiveScripts {
  scripts: LiveScript[];
}

export interface WatchLiveOptions {
  signal?: AbortSignal | undefined;
}

@Injectable()
export class LiveScriptService {
  private readonly scripts = new Map<string, LiveScript>();
  private change = Promise.withResolvers<void>();

  public started(script: LiveScript): void {
    this.scripts.set(script.id, script);
    this.changed();
  }

  public ended(id: string): void {
    if (this.scripts.delete(id)) {
      this.changed();
    }
  }

  public async *watchLive({
    signal,
  }: WatchLiveOptions): AsyncGenerator<LiveScripts> {
    const aborted = Promise.withResolvers<void>();
    const stop = (): void => {
      aborted.resolve();
    };
    signal?.addEventListener("abort", stop, { once: true });
    try {
      for (;;) {
        if (signal?.aborted === true) {
          return;
        }
        const next = this.change.promise;
        yield { scripts: [...this.scripts.values()] };
        await Promise.race([next, aborted.promise]);
      }
    } finally {
      signal?.removeEventListener("abort", stop);
    }
  }

  private changed(): void {
    this.change.resolve();
    this.change = Promise.withResolvers<void>();
  }
}
