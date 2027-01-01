import { Injectable } from "@nestjs/common";
import {
  DEVICE_KINDS,
  type DeviceKind,
} from "@repo/core/modules/device-storage/domain/device-storage/device-storage.catalog";
import type {
  AgentFolder,
  BrowsedItem,
  DeviceStoredKind,
  ListAsked,
  StoredItem,
} from "@repo/core/modules/device-storage/domain/device-storage/device-storage.types";
import { LoggingService } from "@repo/core/modules/logging/logging.service";

@Injectable()
export class StoredKindsService {
  private readonly kinds = new Map<DeviceKind, DeviceStoredKind>();
  private readonly folders = new Map<string, AgentFolder>();

  public constructor(private readonly logger: LoggingService) {}

  public register(kind: DeviceStoredKind): void {
    if (this.kinds.has(kind.name)) {
      throw new Error(`The device kind ${kind.name} is registered twice`);
    }
    this.kinds.set(kind.name, kind);
  }

  public registerAgentFolder(folder: AgentFolder): void {
    if (this.folders.has(folder.agent)) {
      throw new Error(`The folder of ${folder.agent} is registered twice`);
    }
    this.folders.set(folder.agent, folder);
  }

  public all(): DeviceStoredKind[] {
    return DEVICE_KINDS.flatMap((name) => {
      const kind = this.kinds.get(name);
      return kind === undefined ? [] : [kind];
    });
  }

  public named(name: DeviceKind): DeviceStoredKind | null {
    return this.kinds.get(name) ?? null;
  }

  public async itemsOf(
    kind: DeviceStoredKind,
    asked: ListAsked = { refreshesBehind: false },
  ): Promise<(StoredItem | BrowsedItem)[] | null> {
    try {
      return await kind.list(asked);
    } catch (error) {
      this.logger.warn("the items of a device kind could not be listed", {
        kind: kind.name,
        err: error,
      });
      return null;
    }
  }

  public agentFolders(): AgentFolder[] {
    return [...this.folders.values()];
  }
}
