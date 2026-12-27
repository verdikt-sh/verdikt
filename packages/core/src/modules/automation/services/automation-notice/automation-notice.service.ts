import { Injectable } from "@nestjs/common";
import { leftOf } from "@repo/core/libs/async/versioned-stream";

export interface AutomationChange {
  automationId: string;
}

export interface WatchAutomationsOptions {
  signal?: AbortSignal | undefined;
}

interface Reader {
  changed: Set<string>;
  wake: PromiseWithResolvers<void>;
}

@Injectable()
export class AutomationNoticeService {
  readonly #readers = new Set<Reader>();

  public changed(automationId: string): void {
    for (const reader of this.#readers) {
      reader.changed.add(automationId);
      reader.wake.resolve();
    }
  }

  public async *watch({
    signal,
  }: WatchAutomationsOptions): AsyncGenerator<AutomationChange> {
    const left = leftOf(signal);
    const reader: Reader = {
      changed: new Set(),
      wake: Promise.withResolvers<void>(),
    };
    this.#readers.add(reader);
    try {
      for (;;) {
        const changed = [...reader.changed];
        reader.changed.clear();
        reader.wake = Promise.withResolvers<void>();
        for (const automationId of changed) {
          yield { automationId };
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
}
