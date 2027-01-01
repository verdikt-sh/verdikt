import { Injectable } from "@nestjs/common";
import { foldedPath, isAtOrUnder } from "@repo/core/libs/fs/folded-path";
import type {
  BrowsedItem,
  ItemRef,
  StoredItem,
} from "@repo/core/modules/device-storage/domain/device-storage/device-storage.types";
import { StorageChoicesDomainService } from "@repo/core/modules/device-storage/domain/services/storage-choices/storage-choices.domain-service";
import type { DeviceStorageChoices } from "@repo/core/modules/device-storage/domain/storage-choices/storage-choices.types";

export interface RemovalFacts {
  choices: DeviceStorageChoices;
  inUse: ReadonlySet<string>;
  now: number;
}

const OF_TASK = "task:";

const IGNORED_FILES = "ignored-files";

export interface KeptPaths {
  keeps(path: string): boolean;
  holds(path: string): boolean;
}

function areNested(one: string, other: string): boolean {
  return isAtOrUnder(one, other) || isAtOrUnder(other, one);
}

function pathPins(
  taskId: string,
  { pinned }: DeviceStorageChoices,
): { pin: ItemRef; path: string }[] {
  const start = `${taskId}:`;
  return pinned
    .filter(({ kind, id }) => kind === IGNORED_FILES && id.startsWith(start))
    .map(({ id }) => ({
      pin: { kind: IGNORED_FILES, id },
      path: foldedPath(id.slice(start.length)),
    }));
}

function worktreePins(taskId: string): ItemRef[] {
  return [
    { kind: IGNORED_FILES, id: taskId },
    { kind: "worktrees", id: taskId },
  ];
}

@Injectable()
export class RemovalGuardDomainService {
  public constructor(private readonly choices: StorageChoicesDomainService) {}

  public mayLeave(
    item: StoredItem | BrowsedItem,
    { choices, inUse }: Omit<RemovalFacts, "now">,
  ): boolean {
    return (
      item.where !== "server" &&
      !item.isWaiting &&
      !item.isHeldOpen &&
      !("isKept" in item && item.isKept) &&
      (item.taskId === null || !inUse.has(item.taskId)) &&
      !this.isKept(item, choices)
    );
  }

  public isKept(item: StoredItem, choices: DeviceStorageChoices): boolean {
    return this.pinsOf(item, choices).length > 0;
  }

  public pinsOf(
    { kind, id, name, taskId }: StoredItem,
    choices: DeviceStorageChoices,
  ): ItemRef[] {
    const held: ItemRef[] = [{ kind, id }];
    if (taskId !== null && kind === "member-documents") {
      held.push({ kind, id: `${OF_TASK}${taskId}` });
    }
    if (taskId !== null && kind === IGNORED_FILES) {
      const path = foldedPath(name);
      held.push(
        ...pathPins(taskId, choices)
          .filter(({ pin }) => pin.id !== id)
          .filter((pinned) => areNested(pinned.path, path))
          .map(({ pin }) => pin),
        ...worktreePins(taskId),
      );
    }
    return held.filter((pin) => this.choices.isPinned(choices, pin));
  }

  public pathPinsOf(choices: DeviceStorageChoices, taskId: string): ItemRef[] {
    return pathPins(taskId, choices).map(({ pin }) => pin);
  }

  public pathsKept(choices: DeviceStorageChoices, taskId: string): KeptPaths {
    const isWhole = this.isWorktreeKept(choices, taskId);
    const pins = pathPins(taskId, choices).map(({ path }) => path);
    return {
      keeps: (path) =>
        isWhole || pins.some((pin) => isAtOrUnder(foldedPath(path), pin)),
      holds: (path) =>
        pins.some((pin) => pin.startsWith(`${foldedPath(path)}/`)),
    };
  }

  public isWorktreeKept(
    choices: DeviceStorageChoices,
    taskId: string,
  ): boolean {
    return worktreePins(taskId).some((pin) =>
      this.choices.isPinned(choices, pin),
    );
  }
}
