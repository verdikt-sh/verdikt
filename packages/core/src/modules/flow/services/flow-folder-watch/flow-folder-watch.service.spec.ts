import {
  ABSENT_FOLDER_RETRY_MS,
  FileWatcherService,
} from "@repo/core/modules/file-watcher/file-watcher.service";
import {
  FlowFolderWatchService,
  type FlowWatchTarget,
} from "@repo/core/modules/flow/services/flow-folder-watch/flow-folder-watch.service";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import {
  FakeFileWatcherAdapter,
  FakeLoggerAdapter,
} from "@repo/core/test-utils/fake-adapters";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const PROJECT_FLOWS = "/code/platform/.verdikt/flows";
const PERSONAL_FLOWS = "/home/ada/.verdikt/flows";
const REMOTE_REFS = "/code/platform/.git/refs/remotes/origin";

function flowsIn(...folders: string[]): FlowWatchTarget[] {
  return folders.map((folder) => ({ folder, files: "flows" }));
}

describe("FlowFolderWatchService", () => {
  let watcher: FakeFileWatcherAdapter;
  let watches: FlowFolderWatchService;
  let told: number;
  let plan: ReturnType<typeof vi.fn<() => Promise<readonly FlowWatchTarget[]>>>;

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    watcher = new FakeFileWatcherAdapter();
    watches = new FlowFolderWatchService(
      new FileWatcherService(watcher),
      new LoggingService(new FakeLoggerAdapter()),
    );
    told = 0;
    watches.onChanged(() => {
      told += 1;
    });
    plan = vi.fn(() => Promise.resolve(flowsIn(PROJECT_FLOWS, PERSONAL_FLOWS)));
  });

  afterEach(async () => {
    await watches.stop();
    vi.useRealTimers();
  });

  it("watches the folders the plan names, and lets go those it names no more", async () => {
    await watches.follow(plan);
    expect(watcher.watched.toSorted()).toEqual(
      [PERSONAL_FLOWS, PROJECT_FLOWS].toSorted(),
    );

    plan.mockResolvedValue(flowsIn(PROJECT_FLOWS));
    await watches.follow(plan);

    expect(watcher.watched).toEqual([PROJECT_FLOWS]);
  });

  it("watches one file of a folder when the plan names it, and tells who listens only when that file changes", async () => {
    plan.mockResolvedValue([{ folder: REMOTE_REFS, files: ["main"] }]);
    await watches.follow(plan);

    watcher.write(`${REMOTE_REFS}/feature`);
    watcher.write(`${REMOTE_REFS}/main`);

    expect(told).toBe(1);
  });

  it("watches a folder again when the plan names other files of it", async () => {
    plan.mockResolvedValue([{ folder: REMOTE_REFS, files: "any" }]);
    await watches.follow(plan);
    watcher.write(`${REMOTE_REFS}/feature`);
    expect(told).toBe(1);

    plan.mockResolvedValue([{ folder: REMOTE_REFS, files: ["main"] }]);
    await watches.follow(plan);
    watcher.write(`${REMOTE_REFS}/feature`);
    watcher.write(`${REMOTE_REFS}/main`);

    expect(watcher.watched).toEqual([REMOTE_REFS]);
    expect(told).toBe(2);
  });

  it("tells who listens when a flow file of a watched folder changes", async () => {
    await watches.follow(plan);

    watcher.write(`${PROJECT_FLOWS}/ship.yaml`);
    watcher.write(`${PROJECT_FLOWS}/notes.md`);

    expect(told).toBe(1);
  });

  it("tells who listens when a .yml flow file changes too", async () => {
    await watches.follow(plan);

    watcher.write(`${PROJECT_FLOWS}/ship.yml`);

    expect(told).toBe(1);
  });

  it("checks a folder that does not exist yet again on a timer, without asking the plan again nor telling anyone while it is still missing", async () => {
    watcher.absent.add(PERSONAL_FLOWS);
    await watches.follow(plan);
    expect(watcher.watched).toEqual([PROJECT_FLOWS]);

    await vi.advanceTimersByTimeAsync(ABSENT_FOLDER_RETRY_MS * 5);

    expect(plan).toHaveBeenCalledTimes(1);
    expect(told).toBe(0);
    expect(watcher.watched).toEqual([PROJECT_FLOWS]);
  });

  it("watches a folder once it appears, and tells who listens", async () => {
    watcher.absent.add(PERSONAL_FLOWS);
    await watches.follow(plan);

    watcher.absent.delete(PERSONAL_FLOWS);
    await vi.advanceTimersByTimeAsync(ABSENT_FOLDER_RETRY_MS);

    expect(watcher.watched).toContain(PERSONAL_FLOWS);
    expect(told).toBe(1);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("checks nothing on a timer when every folder exists", async () => {
    await watches.follow(plan);

    expect(vi.getTimerCount()).toBe(0);
  });

  it("tells who listens when a watched folder is removed, and checks it again until it is back", async () => {
    await watches.follow(plan);

    watcher.remove(PERSONAL_FLOWS);
    expect(told).toBe(1);
    await watches.follow(plan);
    expect(watcher.watched).toEqual([PROJECT_FLOWS]);

    watcher.absent.delete(PERSONAL_FLOWS);
    await vi.advanceTimersByTimeAsync(ABSENT_FOLDER_RETRY_MS);

    expect(watcher.watched).toContain(PERSONAL_FLOWS);
    expect(told).toBe(2);
  });

  it("stops checking missing folders once nothing is to be watched", async () => {
    watcher.absent.add(PERSONAL_FLOWS);
    await watches.follow(plan);

    plan.mockResolvedValue([]);
    await watches.follow(plan);

    expect(watcher.watched).toEqual([]);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("lets every folder go and clears its timer when it stops", async () => {
    watcher.absent.add(PERSONAL_FLOWS);
    await watches.follow(plan);

    await watches.stop();
    watcher.absent.delete(PERSONAL_FLOWS);
    await vi.advanceTimersByTimeAsync(ABSENT_FOLDER_RETRY_MS);

    expect(vi.getTimerCount()).toBe(0);
    expect(watcher.watched).toEqual([]);
  });
});
