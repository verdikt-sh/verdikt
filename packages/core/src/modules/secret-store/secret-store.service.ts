import { Inject, Injectable } from "@nestjs/common";
import {
  SECRET_STORE_PORT,
  type SecretName,
  type SecretRead,
  type SecretStorePort,
  UNREADABLE,
} from "@repo/core/modules/secret-store/adapters/secret-store/secret-store.port";

export const SECRET_READ_DEADLINE_MS = 2000;
export const SECRET_WRITE_DEADLINE_MS = 10_000;

const TIMED_OUT = Symbol("TIMED_OUT");

function after(ms: number): {
  promise: Promise<typeof TIMED_OUT>;
  clear: () => void;
} {
  const deadline = Promise.withResolvers<typeof TIMED_OUT>();
  const timer = setTimeout(() => {
    deadline.resolve(TIMED_OUT);
  }, ms);
  timer.unref();
  return { promise: deadline.promise, clear: () => clearTimeout(timer) };
}

@Injectable()
export class SecretStoreService {
  private readonly readings = new Map<SecretName, Promise<SecretRead>>();
  private readonly lateAnswers = new Map<SecretName, SecretRead>();
  private changes = 0;

  public constructor(
    @Inject(SECRET_STORE_PORT) private readonly store: SecretStorePort,
  ) {}

  public async get(name: SecretName): Promise<SecretRead> {
    const late = this.lateAnswers.get(name) ?? null;
    if (late !== null) {
      this.lateAnswers.delete(name);
      return late;
    }
    const reading = this.reading(name);
    const changes = this.changes;
    const deadline = after(SECRET_READ_DEADLINE_MS);
    try {
      const answer = await Promise.race([reading, deadline.promise]);
      if (answer !== TIMED_OUT) {
        return answer;
      }
      void this.keepLateAnswer({ name, reading, changes });
      return UNREADABLE;
    } finally {
      deadline.clear();
    }
  }

  public set(name: SecretName, value: string): Promise<boolean> {
    this.changed(name);
    return this.written((signal) => this.store.write(name, { value, signal }));
  }

  public replace(name: SecretName, value: string): Promise<boolean> {
    this.changed(name);
    return this.written((signal) =>
      this.store.replace(name, { value, signal }),
    );
  }

  private async written(
    write: (signal: AbortSignal) => Promise<boolean>,
  ): Promise<boolean> {
    const abandon = new AbortController();
    const writing = write(abandon.signal).catch(() => false);
    const deadline = after(SECRET_WRITE_DEADLINE_MS);
    try {
      const written = await Promise.race([writing, deadline.promise]);
      if (written !== TIMED_OUT) {
        return written;
      }
      abandon.abort();
      return await writing;
    } finally {
      deadline.clear();
    }
  }

  public async canKeep(): Promise<boolean> {
    const asking = this.store.canKeep().catch(() => false);
    const deadline = after(SECRET_WRITE_DEADLINE_MS);
    try {
      const answer = await Promise.race([asking, deadline.promise]);
      return answer === true;
    } finally {
      deadline.clear();
    }
  }

  public async isLost(name: SecretName): Promise<boolean> {
    const deadline = after(SECRET_READ_DEADLINE_MS);
    try {
      const answer = await Promise.race([
        this.readOnceOpen(name),
        deadline.promise,
      ]);
      return answer !== TIMED_OUT && answer?.state === "unreadable";
    } finally {
      deadline.clear();
    }
  }

  public async forget(name: SecretName): Promise<void> {
    this.changed(name);
    await this.store.forget(name);
  }

  private async readOnceOpen(name: SecretName): Promise<SecretRead | null> {
    try {
      return (await this.store.canKeep()) ? await this.store.read(name) : null;
    } catch {
      return null;
    }
  }

  private async keepLateAnswer({
    name,
    reading,
    changes,
  }: {
    name: SecretName;
    reading: Promise<SecretRead>;
    changes: number;
  }): Promise<void> {
    const read = await reading;
    if (read.state === "kept" && changes === this.changes) {
      this.lateAnswers.set(name, read);
    }
  }

  private changed(name: SecretName): void {
    this.changes += 1;
    this.lateAnswers.delete(name);
  }

  private reading(name: SecretName): Promise<SecretRead> {
    const inFlight = this.readings.get(name) ?? null;
    if (inFlight !== null) {
      return inFlight;
    }
    const started = this.store.read(name).catch(() => UNREADABLE);
    this.readings.set(name, started);
    void started.finally(() => {
      this.readings.delete(name);
    });
    return started;
  }
}
