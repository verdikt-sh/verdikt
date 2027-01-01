import { Injectable } from "@nestjs/common";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import {
  type DeviceKind,
  scopeOf,
} from "@repo/core/modules/device-storage/domain/device-storage/device-storage.catalog";
import {
  type ListedItem,
  type ListedKind,
  listedItem,
  type MayLeave,
  type MeasuredSize,
  type StoredItem,
  type StoredSize,
  sizeOf,
} from "@repo/core/modules/device-storage/domain/device-storage/device-storage.types";
import { KeptTablesService } from "@repo/core/modules/device-storage/services/kept-tables/kept-tables.service";
import {
  type LastItems,
  LastMeasuresService,
} from "@repo/core/modules/device-storage/services/last-measures/last-measures.service";
import { StorageOverviewService } from "@repo/core/modules/device-storage/services/storage-overview/storage-overview.service";
import { StoredKindsService } from "@repo/core/modules/device-storage/services/stored-kinds/stored-kinds.service";
import { StoredTasksService } from "@repo/core/modules/device-storage/services/stored-tasks/stored-tasks.service";
import { LoggingService } from "@repo/core/modules/logging/logging.service";

const FRESH_MS = 60_000;

interface ListedRemoval {
  kind: ListedKind & { remove: NonNullable<ListedKind["remove"]> };
  ids: readonly string[];
  mayLeave: MayLeave;
}

@Injectable()
export class ListedKindsService {
  private readonly last = new Map<DeviceKind, LastItems>();
  private readonly listing = new Map<DeviceKind, Promise<ListedItem[]>>();
  private readonly removals = new Map<DeviceKind, number>();

  public constructor(
    private readonly kinds: StoredKindsService,
    private readonly tasks: StoredTasksService,
    private readonly tables: KeptTablesService,
    private readonly measures: LastMeasuresService,
    private readonly overviews: StorageOverviewService,
    private readonly clock: ClockService,
    private readonly logger: LoggingService,
  ) {}

  public register(kind: ListedKind): void {
    const { name, remove } = kind;
    this.kinds.register({
      name,
      leavingUnder: null,
      measure: async () =>
        this.measured(await this.told(name, await this.listed(kind))),
      list: async (asked) =>
        this.withHolds(
          name,
          await this.shown(kind, asked?.refreshesBehind === true),
        ),
      remove:
        remove === null
          ? null
          : (ids, mayLeave) =>
              this.remove({ kind: { ...kind, remove }, ids, mayLeave }),
    });
  }

  public registerHistory(kind: DeviceKind, name: string): void {
    this.register({
      name: kind,
      isSlow: false,
      remove: null,
      items: async () => {
        const sizes = await this.tables.bytesOf(this.tables.tablesOf(kind));
        const bytes = [...sizes.values()].reduce((sum, size) => sum + size, 0);
        return bytes === 0 ? [] : [listedItem({ id: kind, name, bytes })];
      },
    });
  }

  private async shown(
    kind: ListedKind,
    refreshesBehind = false,
  ): Promise<ListedItem[]> {
    if (!kind.isSlow) {
      return kind.items();
    }
    const last = await this.lastOf(kind.name);
    if (last === null) {
      return this.listed(kind);
    }
    const age = Math.abs(this.clock.now().getTime() - last.at);
    if (refreshesBehind && age >= FRESH_MS) {
      void this.listedBehind(kind);
    }
    return last.items;
  }

  private listed(kind: ListedKind): Promise<ListedItem[]> {
    if (!kind.isSlow) {
      return kind.items();
    }
    const running =
      this.listing.get(kind.name) ??
      this.listAgain(kind).finally(() => this.listing.delete(kind.name));
    this.listing.set(kind.name, running);
    return running;
  }

  private async listAgain(kind: ListedKind): Promise<ListedItem[]> {
    const before = this.removals.get(kind.name);
    const items = await kind.items();
    if (this.removals.get(kind.name) !== before) {
      return this.listAgain(kind);
    }
    await this.hold(kind.name, items);
    return items;
  }

  private async listedBehind(kind: ListedKind): Promise<void> {
    try {
      await this.listed(kind);
      this.overviews.listedAgain();
    } catch (error) {
      this.logger.warn("the items of a device kind could not be listed", {
        kind: kind.name,
        err: error,
      });
    }
  }

  public removedApart(kind: DeviceKind): void {
    this.removals.set(kind, (this.removals.get(kind) ?? 0) + 1);
  }

  public async lastOf(kind: DeviceKind): Promise<LastItems | null> {
    const last = this.last.get(kind) ?? (await this.measures.itemsOf(kind));
    if (last !== null) {
      this.last.set(kind, last);
    }
    return last;
  }

  private async hold(kind: DeviceKind, items: ListedItem[]): Promise<void> {
    const at = this.clock.now();
    this.last.set(kind, { items, at: at.getTime() });
    await this.measures.keep({ type: "items", kind, items }, at);
  }

  private async withHolds(
    kind: DeviceKind,
    items: readonly ListedItem[],
  ): Promise<StoredItem[]> {
    const [told, held] = await Promise.all([
      this.told(kind, items),
      this.tasks.removalHeldAmong(items.map(({ id }) => ({ kind, id }))),
    ]);
    const waiting = new Set(held.map(({ id }) => id));
    return told.map((item) => ({ ...item, isWaiting: waiting.has(item.id) }));
  }

  private async told(
    kind: DeviceKind,
    items: readonly ListedItem[],
  ): Promise<Omit<StoredItem, "isWaiting">[]> {
    const tasks = await this.tasks.tasksOf(items.map(({ taskId }) => taskId));
    return items.map((item) => {
      const task = item.taskId === null ? undefined : tasks.get(item.taskId);
      return {
        ...item,
        kind,
        taskTitle: task?.title ?? item.taskTitle,
        repository: task?.repository ?? item.repository,
        organisationId: task?.organisationId ?? item.organisationId,
        isPersonal: task?.isPersonal ?? false,
        archivedAt: task?.archivedAt ?? null,
      };
    });
  }

  private measured(
    items: readonly Omit<StoredItem, "isWaiting">[],
  ): MeasuredSize {
    const scoped = items.filter(
      ({ isPersonal, organisationId }) => isPersonal || organisationId !== null,
    );
    return {
      ...sizeOf(items),
      byScope: [
        ...Map.groupBy(scoped, ({ organisationId }) => scopeOf(organisationId)),
      ].map(([scope, held]) => ({ scope, ...sizeOf(held) })),
    };
  }

  private async remove({
    kind,
    ids,
    mayLeave,
  }: ListedRemoval): Promise<StoredSize> {
    const wanted = new Set(ids);
    const items = (await this.shown(kind)).filter(({ id }) => wanted.has(id));
    const removed: ListedItem[] = [];
    if (items.length === 0) {
      return sizeOf(removed);
    }
    try {
      const removeOne = await kind.remove(items);
      for (const item of items) {
        const isFree = async () =>
          (await this.isFree(kind.name, item)) && (await mayLeave(item.id));
        if ((await isFree()) && (await removeOne(item, isFree))) {
          removed.push(item);
        }
      }
    } finally {
      this.removedApart(kind.name);
      this.tables.readAgain();
      await this.leftOut(kind, removed);
      this.overviews.remeasure(kind.name);
    }
    return sizeOf(removed);
  }

  private async leftOut(
    kind: ListedKind,
    removed: readonly ListedItem[],
  ): Promise<void> {
    const last = this.last.get(kind.name);
    if (last === undefined || removed.length === 0) {
      return;
    }
    const gone = new Set(removed.map(({ id }) => id));
    await this.hold(
      kind.name,
      last.items.filter(({ id }) => !gone.has(id)),
    );
  }

  private async isFree(
    kind: DeviceKind,
    { id, taskId }: ListedItem,
  ): Promise<boolean> {
    const held = await this.tasks.removalHeldAmong([{ kind, id }]);
    return held.length === 0 && !(await this.tasks.isInUse(taskId));
  }
}
