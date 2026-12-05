import { mkdir, mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";

import type {
  FileWatch,
  FileWatchSignal,
} from "@repo/core/modules/file-watcher/adapters/file-watcher/file-watcher.port";
import { ParcelFileWatcherAdapter } from "@repo/core/modules/file-watcher/adapters/file-watcher/parcel-file-watcher.adapter";
import {
  type ParcelCallback,
  type ParcelSubscription,
  ParcelWatcherClient,
} from "@repo/core/modules/file-watcher/adapters/file-watcher/parcel-watcher.client";
import { FakeLoggerAdapter } from "@repo/core/test-utils/fake-adapters";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

type Unsubscribe = () => Promise<void>;

class FakeParcelClient extends ParcelWatcherClient {
  public callback: ParcelCallback | null = null;
  public unsubscribedAt: number | null = null;
  public refusal: Error | null = null;
  public unsubscribe: Unsubscribe = () => Promise.resolve();

  public override subscribe(
    _folder: string,
    callback: ParcelCallback,
  ): Promise<ParcelSubscription> {
    if (this.refusal !== null) {
      return Promise.reject(this.refusal);
    }
    this.callback = callback;
    return Promise.resolve({
      unsubscribe: async () => {
        this.unsubscribedAt = Date.now();
        await this.unsubscribe();
      },
    });
  }

  public send(
    error: Error | null,
    events: Parameters<ParcelCallback>[1],
  ): void {
    this.callback?.(error, events);
  }
}

describe("ParcelFileWatcherAdapter", () => {
  let directory: string;
  let folder: string;
  let client: FakeParcelClient;
  let logger: FakeLoggerAdapter;
  let signals: FileWatchSignal[];

  async function watchFolder(
    keep: (name: string) => boolean = () => true,
  ): Promise<FileWatch | null> {
    const adapter = new ParcelFileWatcherAdapter(logger, client);
    return adapter.watch({
      folder,
      keep,
      onSignal: (signal) => {
        signals.push(signal);
      },
    });
  }

  async function watching(): Promise<FileWatch> {
    const watch = await watchFolder();
    if (watch === null) {
      throw new Error("the folder could not be watched");
    }
    return watch;
  }

  beforeEach(async () => {
    directory = await realpath(
      await mkdtemp(join(tmpdir(), "verdikt-parcel-")),
    );
    folder = join(directory, "plan");
    await mkdir(folder);
    client = new FakeParcelClient();
    logger = new FakeLoggerAdapter();
    signals = [];
  });

  afterEach(async () => {
    await rm(directory, { recursive: true, force: true });
  });

  it("watches nothing when parcel refuses a folder that exists", async () => {
    client.refusal = new Error("too many watches");

    await expect(watchFolder()).resolves.toBeNull();
    expect(logger.messages("warn")).toEqual(["a folder could not be watched"]);
  });

  it("stops even when parcel fails to let the folder go", async () => {
    client.unsubscribe = () => Promise.reject(new Error("already gone"));
    const watch = await watching();

    await watch.stop();

    expect(client.unsubscribedAt).not.toBeNull();
    expect(logger.messages("warn")).toEqual([
      "a watched folder could not be let go",
    ]);
  });

  it("signals nothing that comes once it is stopping", async () => {
    const watch = await watching();

    const stopping = watch.stop();
    client.send(null, [{ type: "create", path: join(folder, "plan.md") }]);
    await stopping;

    expect(signals).toEqual([]);
  });

  it("gives up on a parcel that never lets the folder go, after 2 s", async () => {
    client.unsubscribe = () => new Promise<void>(() => undefined);
    const watch = await watching();

    const started = Date.now();
    await watch.stop();

    expect(Date.now() - started).toBeGreaterThanOrEqual(1900);
  });

  it("signals the folder lost on an error, once, and nothing after", async () => {
    await watching();

    client.send(new Error("must re-scan"), []);
    client.send(null, [{ type: "create", path: join(folder, "plan.md") }]);
    client.send(new Error("must re-scan"), []);

    expect(signals).toEqual(["lost"]);
  });

  it("logs a change it could not sort, and keeps watching", async () => {
    let calls = 0;
    await watchFolder(() => {
      calls += 1;
      if (calls === 1) {
        throw new Error("the filter failed");
      }
      return true;
    });

    client.send(null, [{ type: "create", path: join(folder, "a.md") }]);
    client.send(null, [{ type: "create", path: join(folder, "b.md") }]);

    expect(logger.messages("error")).toEqual([
      "a change of a watched folder could not be handled",
    ]);
    expect(signals).toEqual(["changed"]);
  });

  it("lets go of a removed folder only once its removal is 100 ms old", async () => {
    const watch = await watching();
    await rm(folder, { recursive: true });
    const removedAt = Date.now();
    client.send(null, [{ type: "delete", path: folder }]);

    await watch.stop();

    expect(signals).toEqual(["lost"]);
    expect(client.unsubscribedAt).toBeGreaterThanOrEqual(removedAt + 95);
  });

  it("waits for the removal of a folder gone after an error before letting it go", async () => {
    const watch = await watching();
    client.send(new Error("must re-scan"), []);
    await rm(folder, { recursive: true });

    const stopping = watch.stop();
    await delay(300);
    const removedAt = Date.now();
    client.send(null, [{ type: "delete", path: folder }]);
    await stopping;

    expect(signals).toEqual(["lost"]);
    expect(client.unsubscribedAt).toBeGreaterThanOrEqual(removedAt + 95);
  });

  it("waits up to 1 s for the removal of a folder gone after an error", async () => {
    const watch = await watching();
    client.send(new Error("must re-scan"), []);
    await rm(folder, { recursive: true });

    const started = Date.now();
    await watch.stop();

    expect(client.unsubscribedAt).toBeGreaterThanOrEqual(started + 950);
  });
});
