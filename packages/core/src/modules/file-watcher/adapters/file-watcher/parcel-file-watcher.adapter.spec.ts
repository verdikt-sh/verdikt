import {
  mkdir,
  mkdtemp,
  realpath,
  rename,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";

import type {
  FileWatch,
  FileWatchSignal,
} from "@repo/core/modules/file-watcher/adapters/file-watcher/file-watcher.port";
import {
  FOLDER_CHECK_MS,
  ParcelFileWatcherAdapter,
} from "@repo/core/modules/file-watcher/adapters/file-watcher/parcel-file-watcher.adapter";
import {
  type ParcelCallback,
  type ParcelSubscription,
  ParcelWatcherClient,
} from "@repo/core/modules/file-watcher/adapters/file-watcher/parcel-watcher.client";
import { FakeLoggerAdapter } from "@repo/core/test-utils/fake-adapters";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

type Unsubscribe = () => Promise<void>;

class FakeParcelClient extends ParcelWatcherClient {
  public callback: ParcelCallback | null = null;
  public unsubscribedAt: number | null = null;
  public subscribed = 0;
  public unsubscribed = 0;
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
    this.subscribed += 1;
    return Promise.resolve({
      unsubscribe: async () => {
        this.unsubscribedAt = Date.now();
        this.unsubscribed += 1;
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
    depth = 0,
  ): Promise<FileWatch | null> {
    const adapter = new ParcelFileWatcherAdapter(logger, client);
    return adapter.watch({
      folder,
      depth,
      keep,
      onSignal: (signal) => {
        signals.push(signal);
      },
    });
  }

  async function watching(
    keep: (name: string) => boolean = () => true,
    depth = 0,
  ): Promise<FileWatch> {
    const watch = await watchFolder(keep, depth);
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

  it("with a depth, watches a new subfolder anew, and signals a kept file already written in it", async () => {
    await watchFolder((name) => name.endsWith(".md"), 2);
    await mkdir(join(folder, "variants", "terse"), { recursive: true });
    await writeFile(join(folder, "variants", "terse", "plan.md"), "# Plan");

    client.send(null, [{ type: "create", path: join(folder, "variants") }]);

    await vi.waitFor(() => {
      expect(signals).toEqual(["changed"]);
    });
    expect(client.subscribed).toBe(2);
    expect(client.unsubscribed).toBe(1);
  });

  it("signals the folder lost when parcel refuses to watch it anew for a new subfolder", async () => {
    await watchFolder((name) => name.endsWith(".md"), 2);
    await mkdir(join(folder, "variants"));
    client.refusal = new Error("too many watches");

    client.send(null, [{ type: "create", path: join(folder, "variants") }]);

    await vi.waitFor(() => {
      expect(signals).toEqual(["lost"]);
    });
    expect(logger.messages("warn")).toEqual([
      "a watched folder could not be watched again",
    ]);
  });

  it("watches nothing anew for a new subfolder past its depth", async () => {
    await watchFolder(() => true, 1);
    await mkdir(join(folder, "variants", "terse"), { recursive: true });

    client.send(null, [
      { type: "create", path: join(folder, "variants", "terse") },
    ]);
    await delay(100);

    expect(client.subscribed).toBe(1);
  });

  it("lets go of the subscription made for a new subfolder when it stops meanwhile", async () => {
    const watch = await watching(() => true, 2);
    await mkdir(join(folder, "variants"));

    client.send(null, [{ type: "create", path: join(folder, "variants") }]);
    await watch.stop();

    expect(client.unsubscribed).toBe(client.subscribed);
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

describe("ParcelFileWatcherAdapter, with a link on the way to the folder", () => {
  const SIGNAL_TIMEOUT = { timeout: FOLDER_CHECK_MS + 4000, interval: 20 };
  let home: string;
  let signals: FileWatchSignal[];
  let names: string[];
  let watch: FileWatch | null;

  beforeEach(async () => {
    home = await realpath(await mkdtemp(join(tmpdir(), "verdikt-parcel-")));
    signals = [];
    names = [];
    watch = null;
  });

  afterEach(async () => {
    await watch?.stop();
    await rm(home, { recursive: true, force: true });
  });

  async function watchTools(): Promise<void> {
    const adapter = new ParcelFileWatcherAdapter(new FakeLoggerAdapter());
    watch = await adapter.watch({
      folder: join(home, ".verdikt", "tools"),
      depth: Number.POSITIVE_INFINITY,
      keep: (name) => {
        names.push(name);
        return name.endsWith(".sh");
      },
      onSignal: (signal) => {
        signals.push(signal);
      },
    });
    expect(watch).not.toBeNull();
  }

  it("signals a change under a linked parent folder, by the same name as without the link", async () => {
    const real = join(home, "dotfiles", "verdikt", "tools");
    await mkdir(join(real, "videos"), { recursive: true });
    await symlink(join(home, "dotfiles", "verdikt"), join(home, ".verdikt"));
    await watchTools();

    await writeFile(join(real, "videos", "cut.sh"), "echo\n");

    await vi.waitFor(() => {
      expect(signals).toContain("changed");
    }, SIGNAL_TIMEOUT);
    expect(names).toContain("videos/cut.sh");
    expect(signals).not.toContain("lost");
  });

  it("signals a change in a folder that is a link, written through the link", async () => {
    await mkdir(join(home, "shared"));
    await mkdir(join(home, ".verdikt"));
    await symlink(join(home, "shared"), join(home, ".verdikt", "tools"));
    await watchTools();

    await writeFile(join(home, ".verdikt", "tools", "cut.sh"), "echo\n");

    await vi.waitFor(() => {
      expect(signals).toContain("changed");
    }, SIGNAL_TIMEOUT);
    expect(names).toContain("cut.sh");
  });

  it("signals the folder lost once its link leads somewhere else, so that it is watched anew", async () => {
    await mkdir(join(home, "one", "tools"), { recursive: true });
    await mkdir(join(home, "two", "tools"), { recursive: true });
    await symlink(join(home, "one"), join(home, ".verdikt"));
    await watchTools();

    await symlink(join(home, "two"), join(home, "next"));
    await rename(join(home, "next"), join(home, ".verdikt"));

    await vi.waitFor(() => {
      expect(signals).toContain("lost");
    }, SIGNAL_TIMEOUT);
  });

  it("signals the folder lost once it moved and a link took the place of its parent", async () => {
    await mkdir(join(home, ".verdikt", "tools"), { recursive: true });
    await watchTools();

    await rename(join(home, ".verdikt"), join(home, "dotfiles"));
    await symlink(join(home, "dotfiles"), join(home, ".verdikt"));

    await vi.waitFor(() => {
      expect(signals).toContain("lost");
    }, SIGNAL_TIMEOUT);
  });

  it("signals nothing while the parent folder is away, and the folder lost once it is back, so that it is read again", async () => {
    await mkdir(join(home, ".verdikt", "tools"), { recursive: true });
    await watchTools();

    await rename(join(home, ".verdikt"), join(home, "away"));
    await delay(FOLDER_CHECK_MS * 2 + 200);
    expect(signals).toEqual([]);

    await rename(join(home, "away"), join(home, ".verdikt"));
    await vi.waitFor(() => {
      expect(signals).toContain("lost");
    }, SIGNAL_TIMEOUT);
  });

  it("signals nothing while the folder stays where it is", async () => {
    await mkdir(join(home, "one", "tools"), { recursive: true });
    await symlink(join(home, "one"), join(home, ".verdikt"));
    await watchTools();

    await delay(FOLDER_CHECK_MS * 2 + 200);

    expect(signals).toEqual([]);
  });
});
