import { mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, extname, join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";

import { FakeFileWatcherAdapter } from "@repo/core/modules/file-watcher/adapters/file-watcher/fake-file-watcher.adapter";
import type {
  FileWatch,
  FileWatcherPort,
  FileWatchSignal,
} from "@repo/core/modules/file-watcher/adapters/file-watcher/file-watcher.port";
import { ParcelFileWatcherAdapter } from "@repo/core/modules/file-watcher/adapters/file-watcher/parcel-file-watcher.adapter";
import { FakeLoggerAdapter } from "@repo/core/test-utils/fake-adapters";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const ROOT_AGE_MS = 600;
const QUIET_MS = 700;
const SIGNAL_TIMEOUT = { timeout: 5000, interval: 20 };

interface WatcherUnderTest {
  port: FileWatcherPort;
  folder: string;
  missing: string;
  write: (name: string) => Promise<void>;
  removeFolder: () => Promise<void>;
  quiet: () => Promise<void>;
  close: () => Promise<void>;
}

async function realWatcher(): Promise<WatcherUnderTest> {
  const directory = await realpath(
    await mkdtemp(join(tmpdir(), "verdikt-watch-")),
  );
  const folder = join(directory, "plan");
  await mkdir(folder);
  const madeAt = Date.now();
  return {
    port: new ParcelFileWatcherAdapter(new FakeLoggerAdapter()),
    folder,
    missing: join(directory, "missing"),
    write: async (name) => {
      await mkdir(dirname(join(folder, name)), { recursive: true });
      await writeFile(join(folder, name), "# Plan");
    },
    removeFolder: async () => {
      await delay(Math.max(0, madeAt + ROOT_AGE_MS - Date.now()));
      await rm(folder, { recursive: true, force: true });
    },
    quiet: () => delay(QUIET_MS),
    close: () => rm(directory, { recursive: true, force: true }),
  };
}

function fakeWatcher(): Promise<WatcherUnderTest> {
  const port = new FakeFileWatcherAdapter();
  const folder = "/fake/worktree/.verdikt/tasks/plan";
  const missing = "/fake/worktree/.verdikt/tasks/missing";
  port.absent.add(missing);
  return Promise.resolve({
    port,
    folder,
    missing,
    write: (name) => {
      port.write(join(folder, name));
      return Promise.resolve();
    },
    removeFolder: () => {
      port.remove(folder);
      return Promise.resolve();
    },
    quiet: () => Promise.resolve(),
    close: () => Promise.resolve(),
  });
}

function keepsDocuments(name: string): boolean {
  return [".md", ".html"].includes(extname(name).toLowerCase());
}

describe.each([
  ["ParcelFileWatcherAdapter", realWatcher] as const,
  ["FakeFileWatcherAdapter", fakeWatcher] as const,
])("%s", (_name, create) => {
  let watcher: WatcherUnderTest;
  let signals: FileWatchSignal[];
  let watches: FileWatch[];

  async function watchFolder(
    onSignal: (signal: FileWatchSignal) => void = (signal) => {
      signals.push(signal);
    },
  ): Promise<FileWatch> {
    const watch = await watcher.port.watch({
      folder: watcher.folder,
      keep: keepsDocuments,
      onSignal,
    });
    if (watch === null) {
      throw new Error("the folder could not be watched");
    }
    watches.push(watch);
    return watch;
  }

  beforeEach(async () => {
    watcher = await create();
    signals = [];
    watches = [];
  });

  afterEach(async () => {
    await Promise.all(watches.map((watch) => watch.stop()));
    await watcher.close();
  });

  it("signals a change when a kept file is written in the folder", async () => {
    await watchFolder();

    await watcher.write("plan.md");

    await vi.waitFor(() => {
      expect(signals).toContain("changed");
    }, SIGNAL_TIMEOUT);
    expect(signals).not.toContain("lost");
  });

  it("signals nothing for a file it does not keep, or a file in a subfolder", async () => {
    await watchFolder();

    await watcher.write("notes.txt");
    await watcher.write("drafts/old.md");
    await watcher.quiet();

    expect(signals).toEqual([]);
  });

  it("with a depth, asks about a file that deep in a subfolder by its path from the folder, and about nothing deeper", async () => {
    const asked: string[] = [];
    const watch = await watcher.port.watch({
      folder: watcher.folder,
      depth: 2,
      keep: (path) => {
        asked.push(path);
        return path.startsWith("variants/") && keepsDocuments(path);
      },
      onSignal: (signal) => {
        signals.push(signal);
      },
    });
    if (watch === null) throw new Error("the folder could not be watched");
    watches.push(watch);

    await watcher.write("variants/terse/a/deep.md");
    await watcher.quiet();
    expect(signals).toEqual([]);
    await watcher.write("variants/terse/plan.md");

    await vi.waitFor(() => {
      expect(signals).toContain("changed");
    }, SIGNAL_TIMEOUT);
    expect(asked).toContain("variants/terse/plan.md");
    expect(asked).not.toContain("variants/terse/a/deep.md");
  });

  it("signals nothing once stopped", async () => {
    const watch = await watchFolder();

    await watch.stop();
    await watcher.write("plan.md");
    await watcher.quiet();

    expect(signals).toEqual([]);
  });

  it("stops once, however many times it is asked to", async () => {
    const watch = await watchFolder();

    await Promise.all([watch.stop(), watch.stop()]);
    await watch.stop();
    await watcher.write("plan.md");
    await watcher.quiet();

    expect(signals).toEqual([]);
  });

  it("signals the folder lost when it is removed, then stops", async () => {
    const watch = await watchFolder();

    await watcher.removeFolder();
    await vi.waitFor(() => {
      expect(signals).toContain("lost");
    }, SIGNAL_TIMEOUT);

    await expect(watch.stop()).resolves.toBeUndefined();
  });

  it("watches nothing in a folder that does not exist", async () => {
    await expect(
      watcher.port.watch({
        folder: watcher.missing,
        keep: keepsDocuments,
        onSignal: () => undefined,
      }),
    ).resolves.toBeNull();
  });

  it("keeps signalling when the one it signals throws", async () => {
    let calls = 0;
    await watchFolder(() => {
      calls += 1;
      throw new Error("the listener failed");
    });

    await watcher.write("plan.md");
    await vi.waitFor(() => {
      expect(calls).toBeGreaterThan(0);
    }, SIGNAL_TIMEOUT);
    await watcher.quiet();
    await watcher.write("review.md");

    await vi.waitFor(() => {
      expect(calls).toBeGreaterThan(1);
    }, SIGNAL_TIMEOUT);
  });
});
