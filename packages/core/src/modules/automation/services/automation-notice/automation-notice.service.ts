import { Injectable } from "@nestjs/common";
import { leftOf } from "@repo/core/libs/async/versioned-stream";

export interface AutomationChange {
  automationId: string;
  archivedTaskIds: string[];
}

export interface WatchAutomationsOptions {
  signal?: AbortSignal | undefined;
}

interface Reader {
  changed: Map<string, Set<string>>;
  wake: PromiseWithResolvers<void>;
}

@Injectable()
export class AutomationNoticeService {
  readonly #readers = new Set<Reader>();
  readonly #listeners = new Set<(automationId: string) => void>();

  public onChanged(listener: (automationId: string) => void): void {
    this.#listeners.add(listener);
  }

  public changed(automationId: string): void {
    this.tell(automationId, []);
  }

  public archived(automationId: string, taskId: string): void {
    this.tell(automationId, [taskId]);
  }

  public async *watch({
    signal,
  }: WatchAutomationsOptions): AsyncGenerator<AutomationChange> {
    const left = leftOf(signal);
    const reader: Reader = {
      changed: new Map(),
      wake: Promise.withResolvers<void>(),
    };
    this.#readers.add(reader);
    try {
      for (;;) {
        const changed = [...reader.changed];
        reader.changed.clear();
        reader.wake = Promise.withResolvers<void>();
        for (const [automationId, taskIds] of changed) {
          yield { automationId, archivedTaskIds: [...taskIds] };
        }
        await Promise.race([reader.wake.promise, left]);
        if (signal?.aborted === true) {
          return;
        }
      }
    } finally {
      this.#readers.delete(reader);
    }
  }

  private tell(automationId: string, archivedTaskIds: readonly string[]): void {
    for (const { changed, wake } of this.#readers) {
      const known = changed.get(automationId) ?? new Set();
      changed.set(automationId, known);
      for (const taskId of archivedTaskIds) {
        known.add(taskId);
      }
      wake.resolve();
    }
    for (const listener of this.#listeners) {
      listener(automationId);
    }
  }
}
