import { writeFile } from "node:fs/promises";
import { join } from "node:path";

import type { INestApplicationContext } from "@nestjs/common";
import { CommandBus } from "@nestjs/cqrs";
import type { TestingModule } from "@nestjs/testing";
import type { FakeClockAdapter } from "@repo/core/modules/clock/adapters/clock/fake-clock.adapter";
import { SqliteDatabaseDialectAdapter } from "@repo/core/modules/database/adapters/database-dialect/sqlite-database-dialect.adapter";
import { InMemoryStoredFilesAdapter } from "@repo/core/modules/device-storage/adapters/stored-files/in-memory-stored-files.adapter";
import { STORED_FILES_PORT } from "@repo/core/modules/device-storage/adapters/stored-files/stored-files.port";
import { CoreDeviceStorageModule } from "@repo/core/modules/device-storage/device-storage.module";
import {
  type BroughtBackItems,
  type BrowsedItem,
  type DeviceKind,
  DeviceStorageService,
  type DeviceStoredKind,
  type ItemRef,
  type MayLeave,
  type MatchedPaths,
  type MatchingInput,
  type PathSearch,
  type MeasuredSize,
  type StoredItem,
  type StoredPath,
  type StoredSize,
  type StoredTask,
  type TaskStorageSource,
  type TaskWorktree,
} from "@repo/core/modules/device-storage/device-storage.service";
import { sizeOf } from "@repo/core/modules/device-storage/domain/device-storage/device-storage.types";
import {
  type PathMatcher,
  RulePatternDomainService,
} from "@repo/core/modules/device-storage/domain/services/rule-pattern/rule-pattern.domain-service";
import { StorageMovesService } from "@repo/core/modules/device-storage/services/storage-moves/storage-moves.service";
import { StorageOverviewService } from "@repo/core/modules/device-storage/services/storage-overview/storage-overview.service";
import { StorageRemovalService } from "@repo/core/modules/device-storage/services/storage-removal/storage-removal.service";
import { StorageUpkeepService } from "@repo/core/modules/device-storage/services/storage-upkeep/storage-upkeep.service";
import { StoredKindsService } from "@repo/core/modules/device-storage/services/stored-kinds/stored-kinds.service";
import { TurnTaskCommand } from "@repo/core/modules/task/commands/turn-task/turn-task.command";
import {
  bootServerService,
  SERVER_SCRIPT,
} from "@repo/core/test-utils/server-service-testing";
import { StubCipher } from "@repo/core/test-utils/server-testing";
import { vi } from "vitest";

export type StorageOverview = Awaited<
  ReturnType<StorageOverviewService["overview"]>
>;

export type FakeStoredFiles = InMemoryStoredFilesAdapter;

export function deviceKindOf(
  app: INestApplicationContext,
  name: DeviceKind,
): DeviceStoredKind {
  const kind = app
    .get(StoredKindsService, { strict: false })
    .all()
    .find((one) => one.name === name);
  if (kind === undefined) {
    throw new Error(`no module registers the device kind ${name}`);
  }
  return kind;
}

export function bringsBack(
  app: INestApplicationContext,
  back: BroughtBackItems,
): void {
  vi.spyOn(
    app.get(StorageMovesService, { strict: false }),
    "bringBack",
  ).mockResolvedValue(back);
}

export async function measuredBytesOf(
  app: INestApplicationContext,
  kind: DeviceKind,
): Promise<number> {
  const { kinds } = await app
    .get(StorageOverviewService, { strict: false })
    .overview();
  return kinds.find((one) => one.kind === kind)?.size?.bytes ?? 0;
}

export function removalsOf(
  app: INestApplicationContext,
): StorageRemovalService {
  return app.get(StorageRemovalService, { strict: false });
}

export function removeFrom(
  app: INestApplicationContext,
  { kind, ids }: { kind: DeviceKind; ids: readonly string[] },
): Promise<StoredSize> {
  return app
    .get(StorageRemovalService, { strict: false })
    .remove(ids.map((id) => ({ kind, id })));
}

export function clearCachesOf(
  app: INestApplicationContext,
): Promise<StoredSize> {
  return app.get(StorageRemovalService, { strict: false }).clearCaches();
}

export function pinIn(
  app: INestApplicationContext,
  item: ItemRef,
): Promise<void> {
  return app
    .get(StorageRemovalService, { strict: false })
    .change({ type: "pin", items: [item] });
}

export function removeUnusedModules(
  app: INestApplicationContext,
  scope: "all" | "personal",
): Promise<void> {
  return app.get(StorageRemovalService, { strict: false }).change({
    type: "save-rule",
    rule: {
      id: null,
      pattern: "node_modules",
      scope,
      action: { type: "remove", unusedDays: 7 },
    },
  });
}

export function runStorageUpkeep(app: INestApplicationContext): Promise<void> {
  return app.get(StorageUpkeepService, { strict: false }).run();
}

export function pathMatcherOf(pattern: string): PathMatcher {
  return new RulePatternDomainService().matcherOf(pattern);
}

export function pathSearchOf(pattern: string): PathSearch {
  const rules = new RulePatternDomainService();
  return {
    pattern,
    lookedFor: rules.lookedFor(pattern),
    matches: rules.matcherOf(pattern),
  };
}

export function fakeStoredFilesOf(
  app: INestApplicationContext,
): InMemoryStoredFilesAdapter {
  const files = app.get<symbol, unknown>(STORED_FILES_PORT, { strict: false });
  if (!(files instanceof InMemoryStoredFilesAdapter)) {
    throw new TypeError("the app does not run the fake stored files");
  }
  return files;
}

export async function measuredOverviewOf(
  app: INestApplicationContext,
): Promise<StorageOverview> {
  const overviews = app.get(StorageOverviewService, { strict: false });
  await overviews.measure();
  return overviews.overview();
}

export function turnOffTask(
  app: INestApplicationContext,
  taskId: string,
): Promise<void> {
  return app
    .get(CommandBus)
    .execute(new TurnTaskCommand({ taskId, state: "off" }));
}

export const STORAGE_DAY_MS = 86_400_000;

type ItemGiven = Partial<StoredItem> & Pick<StoredItem, "kind" | "id">;

export function storedItem(item: ItemGiven): StoredItem {
  return {
    name: item.id,
    bytes: 10,
    taskId: null,
    taskTitle: null,
    person: null,
    repository: null,
    organisationId: null,
    isPersonal: false,
    archivedAt: null,
    lastOpenedAt: null,
    where: "device",
    comesBack: "no",
    writtenAt: null,
    isWaiting: false,
    isHeldOpen: false,
    ...item,
  };
}

export class FakeStoredKind implements DeviceStoredKind {
  public items: (StoredItem | BrowsedItem)[] = [];
  public readonly leavingUnder = null;
  public isUnread = false;
  public beforeRemoval: ((ids: readonly string[]) => Promise<void>) | null =
    null;
  public afterRemovalOf: ((id: string) => Promise<void>) | null = null;

  public constructor(public readonly name: DeviceStoredKind["name"]) {}

  public readonly remove = async (
    ids: readonly string[],
    mayLeave: MayLeave,
  ): Promise<StoredSize> => {
    await this.beforeRemoval?.(ids);
    const gone: StoredItem[] = [];
    for (const id of ids) {
      const item = this.items.find((one) => one.id === id);
      if (item !== undefined && (await mayLeave(id))) {
        this.items = this.items.filter((one) => one.id !== id);
        gone.push(item);
        await this.afterRemovalOf?.(id);
      }
    }
    return sizeOf(gone);
  };

  public measure(): Promise<MeasuredSize> {
    return Promise.resolve({ ...sizeOf(this.items), byScope: [] });
  }

  public list(): Promise<(StoredItem | BrowsedItem)[]> {
    return this.isUnread
      ? Promise.reject(new Error("no such folder"))
      : Promise.resolve([...this.items]);
  }

  public ids(): string[] {
    return this.items.map(({ id }) => id);
  }
}

export class FakeTaskStorage implements TaskStorageSource {
  public readonly on = new Set<string>();
  public readonly known = new Map<string, StoredTask>();
  public tasks: TaskWorktree[] = [];
  public readonly ignored = new Map<string, StoredPath[]>();
  public readonly written = new Map<string, StoredPath[]>();
  public readonly looked: MatchingInput[] = [];
  public beforeRemoval: (() => Promise<void>) | null = null;

  public tasksOf(ids: readonly string[]): Promise<StoredTask[]> {
    return Promise.resolve(ids.flatMap((id) => this.known.get(id) ?? []));
  }

  public inUse(taskIds: readonly string[]): Promise<ReadonlySet<string>> {
    return Promise.resolve(new Set(taskIds.filter((id) => this.on.has(id))));
  }

  public worktrees(): Promise<TaskWorktree[]> {
    return Promise.resolve(
      this.tasks.map((task) => ({
        ...task,
        isInUse: this.on.has(task.taskId),
      })),
    );
  }

  public async worktree(taskId: string): Promise<TaskWorktree | null> {
    const tasks = await this.worktrees();
    return tasks.find((task) => task.taskId === taskId) ?? null;
  }

  public matching(
    asked: MatchingInput,
  ): Promise<ReadonlyMap<string, MatchedPaths>> {
    this.looked.push(asked);
    const files = this.ignored.get(asked.taskId) ?? [];
    return Promise.resolve(
      new Map(
        asked.searches.map(({ pattern, matches }) => [
          pattern,
          { files: files.filter(({ path }) => matches(path)), notIgnored: 0 },
        ]),
      ),
    );
  }

  public async remove({
    taskId,
    matches,
    isAsked,
  }: Parameters<TaskStorageSource["remove"]>[0]): Promise<StoredSize> {
    await this.beforeRemoval?.();
    const files = this.ignored.get(taskId) ?? [];
    if (!(await isAsked())) {
      return sizeOf([]);
    }
    this.ignored.set(
      taskId,
      files.filter(({ path }) => !matches(path)),
    );
    return sizeOf(files.filter(({ path }) => matches(path)));
  }

  public documents(taskId: string): Promise<StoredPath[]> {
    return Promise.resolve(this.written.get(taskId) ?? []);
  }

  public clearFilesSetAside(): Promise<void> {
    return Promise.resolve();
  }
}

export interface HeldStorage {
  kinds: Map<string, FakeStoredKind>;
  tasks: FakeTaskStorage;
}

export interface StorageBed extends HeldStorage {
  module: TestingModule;
  clock: FakeClockAdapter;
  storage: DeviceStorageService;
  removals: StorageRemovalService;
  upkeep: StorageUpkeepService;
  kind(name: DeviceStoredKind["name"]): FakeStoredKind;
}

export async function bootDeviceStorage(
  directory: string,
  held: HeldStorage = { kinds: new Map(), tasks: new FakeTaskStorage() },
): Promise<StorageBed> {
  const scriptFile = join(directory, "test-server.json");
  await writeFile(
    scriptFile,
    JSON.stringify({ ...SERVER_SCRIPT, features: ["send-rules"] }),
  );
  const { module, clock } = await bootServerService({
    directory,
    scriptFile,
    cipher: new StubCipher(),
    imports: [CoreDeviceStorageModule],
    dialect: new SqliteDatabaseDialectAdapter({
      filename: join(directory, "app.db"),
    }),
  });
  const storage = module.get(DeviceStorageService);
  const { kinds, tasks } = held;
  for (const kind of kinds.values()) {
    storage.register(kind);
  }
  storage.tasksWith(tasks);
  return {
    module,
    clock,
    storage,
    kinds,
    tasks,
    removals: module.get(StorageRemovalService),
    upkeep: module.get(StorageUpkeepService),
    kind: (name) => {
      const known = kinds.get(name);
      if (known !== undefined) {
        return known;
      }
      const made = new FakeStoredKind(name);
      kinds.set(name, made);
      storage.register(made);
      return made;
    },
  };
}
