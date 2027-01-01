import { basename, join } from "node:path";

import { Inject, Injectable, type OnModuleInit } from "@nestjs/common";
import { DATA_PATHS, type DataPathName } from "@repo/core/libs/paths/data-path";
import {
  PAGE_CACHES_PORT,
  type PageCachesPort,
} from "@repo/core/modules/app-storage/adapters/page-caches/page-caches.port";
import { APP_TABLES } from "@repo/core/modules/app-storage/domain/app-storage/app-tables.catalog";
import {
  APP_KINDS,
  type AppKind,
  DATA_PATH_USES,
  type DataPathUse,
} from "@repo/core/modules/app-storage/domain/app-storage/data-path-uses.catalog";
import { PageCacheListingDomainService } from "@repo/core/modules/app-storage/domain/services/page-cache-listing/page-cache-listing.domain-service";
import { CoreConfigService } from "@repo/core/modules/config/config.service";
import {
  DeviceStorageService,
  type ListedItem,
  listedItem,
  type RemoveOne,
} from "@repo/core/modules/device-storage/device-storage.service";

const DATABASE = "app.db";

const APP_FILES = { id: "app-files", name: "The app's own files" };

const DATABASE_JOURNALS = [`${DATABASE}-wal`, `${DATABASE}-shm`];

const BACKUP = /^app\.db\..+\.bak$/u;

const REMOVABLE: Partial<Record<AppKind, (name: string) => boolean>> = {
  backups: () => true,
  caches: (name) => name === "compile-cache",
};

const COMES_BACK: Record<AppKind, ListedItem["comesBack"]> = {
  usage: "no",
  backups: "no",
  caches: "rebuilt",
  database: "no",
  accounts: "no",
  logs: "no",
};

function isDataPath(name: string): name is DataPathName {
  return DATA_PATHS.some((known) => known === name);
}

function kindOf(name: string): AppKind | null {
  if (BACKUP.test(name)) {
    return "backups";
  }
  if (DATABASE_JOURNALS.includes(name)) {
    return "database";
  }
  if (!isDataPath(name)) {
    return "database";
  }
  const use: DataPathUse = DATA_PATH_USES[name];
  return "kind" in use ? use.kind : null;
}

@Injectable()
export class AppStorageService implements OnModuleInit {
  public constructor(
    private readonly config: CoreConfigService,
    private readonly storage: DeviceStorageService,
    private readonly pages: PageCacheListingDomainService,
    @Inject(PAGE_CACHES_PORT) private readonly pageCaches: PageCachesPort,
  ) {}

  public onModuleInit(): void {
    for (const name of APP_KINDS) {
      const canRemove = REMOVABLE[name] !== undefined;
      this.storage.registerListed({
        name,
        isSlow: false,
        items: () => this.items(name),
        remove: canRemove ? () => this.removal(name) : null,
      });
    }
  }

  public tableReasons(): Readonly<Record<string, string>> {
    return APP_TABLES;
  }

  private async items(kind: AppKind): Promise<ListedItem[]> {
    const paths = await this.pathsOf(kind);
    const [sizes, written] = await Promise.all([
      this.storage.bytesOf(paths),
      this.storage.writtenAtOf(paths),
    ]);
    const apart = kind === "database" ? await this.countedApart() : 0;
    const entries = [...sizes]
      .map(([path, bytes]) => ({
        name: basename(path),
        bytes: basename(path) === DATABASE ? Math.max(0, bytes - apart) : bytes,
        writtenAt: written.get(path) ?? null,
      }))
      .filter(({ bytes }) => bytes > 0);
    if (kind === "database") {
      return this.together(entries);
    }
    return [
      ...entries
        .filter(({ name }) => !this.pages.has(name))
        .map((entry) =>
          listedItem({
            ...entry,
            id: entry.name,
            comesBack: COMES_BACK[kind],
          }),
        ),
      ...this.pages
        .listed(entries.filter(({ name }) => this.pages.has(name)))
        .map((item) => listedItem({ ...item, comesBack: COMES_BACK[kind] })),
    ];
  }

  private together(
    entries: readonly { bytes: number; writtenAt: number | null }[],
  ): ListedItem[] {
    const bytes = entries.reduce((sum, entry) => sum + entry.bytes, 0);
    const writtenAt = Math.max(...entries.map((entry) => entry.writtenAt ?? 0));
    return entries.length === 0
      ? []
      : [listedItem({ ...APP_FILES, bytes, writtenAt: writtenAt || null })];
  }

  private async countedApart(): Promise<number> {
    const tables = [...this.storage.keptTables().keys()];
    const sizes = await this.storage.tableBytes(tables);
    return [...sizes.values()].reduce((sum, bytes) => sum + bytes, 0);
  }

  private async pathsOf(kind: AppKind): Promise<string[]> {
    const folder = this.config.findDataFolder();
    const names = folder === null ? [] : await this.storage.namesIn(folder);
    const logs = kind === "logs" ? this.config.getLogsDir() : null;
    return [
      ...new Set([
        ...(folder === null
          ? []
          : names
              .filter((name) => kindOf(name) === kind)
              .map((name) => join(folder, name))),
        ...(logs === null ? [] : [logs]),
      ]),
    ];
  }

  private removal(kind: AppKind): Promise<RemoveOne> {
    const folder = this.config.findDataFolder();
    return Promise.resolve(async ({ id }) => {
      const page = kind === "caches" ? this.pages.cacheOf(id) : null;
      if (page !== null) {
        return this.pageCaches.clear(page);
      }
      if (
        folder === null ||
        kindOf(id) !== kind ||
        REMOVABLE[kind]?.(id) !== true
      ) {
        return false;
      }
      await this.storage.removeFiles([join(folder, id)]);
      return true;
    });
  }
}
