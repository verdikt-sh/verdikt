import { Injectable } from "@nestjs/common";
import type { DeviceKind } from "@repo/core/modules/device-storage/domain/device-storage/device-storage.catalog";
import { DeviceStorageNotAvailableException } from "@repo/core/modules/device-storage/domain/device-storage/device-storage.exceptions";
import type {
  BroughtBackItems,
  BrowsedItem,
  ItemRef,
  MovePreviewAsk,
  MoveSource,
  KnownServerKeeps,
  MoveStatus,
  OnlyThereAsk,
  OnlyThereSource,
  ServerKeepsSource,
  StayingShare,
  StoredItem,
} from "@repo/core/modules/device-storage/domain/device-storage/device-storage.types";
import { StoredTasksService } from "@repo/core/modules/device-storage/services/stored-tasks/stored-tasks.service";

@Injectable()
export class StorageMovesService {
  private readonly sources = new Map<DeviceKind, MoveSource>();
  private keeps: ServerKeepsSource | null = null;
  private there: OnlyThereSource | null = null;

  public constructor(private readonly tasks: StoredTasksService) {}

  public moveWith(source: MoveSource): void {
    if (this.sources.has(source.kind)) {
      throw new Error(`The kind ${source.kind} already says how it moves`);
    }
    this.sources.set(source.kind, source);
  }

  public async statuses(): Promise<MoveStatus[]> {
    const statuses = await Promise.all(
      [...this.sources.values()].map((source) => source.statuses()),
    );
    return statuses.flat();
  }

  public keepsWith(source: ServerKeepsSource): void {
    this.keeps = source;
  }

  public onlyThereWith(source: OnlyThereSource): void {
    this.there = source;
  }

  public keptBy(orgId: string): KnownServerKeeps {
    return this.keeps?.(orgId) ?? { rules: null, isUnread: false };
  }

  public async placed(
    kinds: readonly DeviceKind[],
    items: readonly (BrowsedItem | StoredItem)[],
  ): Promise<(BrowsedItem | StoredItem)[]> {
    const placed: (BrowsedItem | StoredItem)[] = items.filter(
      ({ kind }) => !this.sources.has(kind),
    );
    for (const [kind, source] of this.sources) {
      if (kinds.includes(kind)) {
        const here = items.filter((item) => item.kind === kind);
        placed.push(...(await this.placedOf(source, here)));
      }
    }
    return placed;
  }

  public async preview(
    kinds: readonly DeviceKind[],
    ask: MovePreviewAsk,
  ): Promise<{
    moves: ItemRef[];
    stays: StayingShare[];
    hidesSecrets: boolean;
  }> {
    const moves: ItemRef[] = [];
    const stays: StayingShare[] = [];
    let hidesSecrets = false;
    for (const kind of kinds) {
      const found = await this.sources.get(kind)?.preview(ask);
      moves.push(...(found?.moves ?? []).map((id) => ({ kind, id })));
      stays.push(...(found?.stays ?? []));
      hidesSecrets ||= found?.hidesSecrets ?? false;
    }
    return { moves, stays, hidesSecrets };
  }

  public moves(kind: string): kind is MoveSource["kind"] {
    return [...this.sources.keys()].some((moved) => moved === kind);
  }

  public async onlyThere(ask: OnlyThereAsk): Promise<MoveStatus[]> {
    return (await this.there?.(ask)) ?? [];
  }

  private async placedOf(
    source: MoveSource,
    here: readonly (BrowsedItem | StoredItem)[],
  ): Promise<(BrowsedItem | StoredItem)[]> {
    const places = new Map(
      (await source.places()).map((place) => [place.id, place]),
    );
    const known = new Set(here.map(({ id }) => id));
    const away = [...places.values()].filter(
      ({ id, where }) => where === "server" && !known.has(id),
    );
    const tasks = await this.tasks.tasksOf(away.map(({ taskId }) => taskId));
    return [
      ...here.map((item) => {
        const place = places.get(item.id);
        return place === undefined || place.where === "server"
          ? item
          : {
              ...item,
              where: place.where,
              comesBack: place.comesBack,
              isKept: "isKept" in item && item.isKept,
              leavesAt: place.leavesAt,
            };
      }),
      ...away.map(({ id, taskId, name, bytes, comesBack }): StoredItem => {
        const task = taskId === null ? undefined : tasks.get(taskId);
        return {
          kind: source.kind,
          id,
          name: name ?? id,
          bytes,
          taskId,
          taskTitle: task?.title ?? null,
          person: null,
          repository: task?.repository ?? null,
          organisationId: task?.organisationId ?? null,
          isPersonal: task?.isPersonal ?? false,
          archivedAt: task?.archivedAt ?? null,
          lastOpenedAt: null,
          where: "server",
          comesBack,
          writtenAt: null,
          isWaiting: false,
          isHeldOpen: false,
        };
      }),
    ];
  }

  public async bringBack(items: readonly ItemRef[]): Promise<BroughtBackItems> {
    const asked = [...Map.groupBy(items, ({ kind }) => kind)].map(
      ([kind, held]) => ({ source: this.sourceOf(kind), held }),
    );
    const total: BroughtBackItems = {
      bytes: 0,
      count: 0,
      missing: [],
      stayed: [],
    };
    for (const { source, held } of asked) {
      const { bytes, count, missing, stayed } = await source.bringBack(held);
      total.missing.push(...missing);
      total.stayed.push(...stayed);
      total.bytes += bytes;
      total.count += count;
    }
    return total;
  }

  private sourceOf(kind: DeviceKind): MoveSource {
    const source = this.sources.get(kind);
    if (source === undefined) {
      throw new DeviceStorageNotAvailableException(
        `Items of the kind ${kind} never leave for a server`,
      );
    }
    return source;
  }
}
