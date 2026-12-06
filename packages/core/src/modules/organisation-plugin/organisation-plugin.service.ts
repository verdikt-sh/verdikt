import { dirname, join, sep } from "node:path";

import { Inject, Injectable } from "@nestjs/common";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import { CoreConfigService } from "@repo/core/modules/config/config.service";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import {
  ORGANISATION_PLUGIN_PORT,
  type OrganisationPluginPort,
} from "@repo/core/modules/organisation-plugin/adapters/organisation-plugin/organisation-plugin.port";
import { PreferenceService } from "@repo/core/modules/preference/preference.service";
import { ServerService } from "@repo/core/modules/server/server.service";

export interface OrganisationPluginFolder {
  path: string;
  namespace: string;
  repository: string;
  organisation: string;
}

interface Published {
  orgId: string;
  repository: string;
  organisation: string;
}

interface Fetch {
  repository: string;
  folder: string;
}

const CLONES_FOLDER = "organisation-plugins";
export const FETCH_EVERY_MS = 10 * 60 * 1000;
export const FETCH_RETRY_MS = 30 * 1000;

interface FetchTimes {
  next: number;
  failures: number;
}

@Injectable()
export class OrganisationPluginService {
  private readonly logger: LoggerPort;
  private readonly fetches = new Map<string, FetchTimes>();
  private readonly running = new Map<string, Promise<void>>();
  private readonly listeners = new Set<() => void>();
  private readonly failureListeners = new Set<(retryInMs: number) => void>();

  public constructor(
    @Inject(ORGANISATION_PLUGIN_PORT)
    private readonly port: OrganisationPluginPort,
    private readonly server: ServerService,
    private readonly preferences: PreferenceService,
    private readonly config: CoreConfigService,
    private readonly clock: ClockService,
    logging: LoggingService,
  ) {
    this.logger = logging.child({ context: "organisation-plugin" });
  }

  public async folder(orgId: string): Promise<OrganisationPluginFolder | null> {
    const published = await this.published(orgId);
    if (published === null) {
      return null;
    }
    const path = this.cloneOf(published);
    const namespace = await this.port.namespace(path);
    return namespace === null
      ? null
      : {
          path,
          namespace,
          repository: published.repository,
          organisation: published.organisation,
        };
  }

  public async currentFolder(): Promise<OrganisationPluginFolder | null> {
    const orgId = await this.server.shown(
      await this.preferences.get("currentOrganisation"),
    );
    return orgId === null ? null : this.folder(orgId);
  }

  public async refresh(): Promise<void> {
    const connections = await this.server.connections();
    await Promise.all(
      connections.map(({ orgId }) => this.refreshOrganisation(orgId)),
    );
  }

  public async forget(orgId: string): Promise<void> {
    const folder = join(this.clones(), orgId);
    const inside = (path: string) => path.startsWith(`${folder}${sep}`);
    await Promise.allSettled(
      [...this.running].filter(([path]) => inside(path)).map(([, run]) => run),
    );
    for (const path of [...this.fetches.keys()].filter(inside)) {
      this.fetches.delete(path);
    }
    await this.port.remove(folder);
  }

  public async sweep(): Promise<void> {
    const database = this.config.findSqlitePath();
    if (database === null) {
      return;
    }
    const connected = new Set(
      (await this.server.connections()).map(({ orgId }) => orgId),
    );
    const clones = join(dirname(database), CLONES_FOLDER);
    for (const orgId of await this.port.folders(clones)) {
      if (!connected.has(orgId)) {
        await this.port.remove(join(clones, orgId));
      }
    }
  }

  private async refreshOrganisation(orgId: string): Promise<void> {
    const published = await this.published(orgId);
    if (published === null) {
      return;
    }
    const repository = published.repository;
    const folder = this.cloneOf(published);
    const running = this.running.get(folder);
    if (running !== undefined) {
      return running;
    }
    const now = this.clock.now().getTime();
    const times = this.fetches.get(folder) ?? { next: now, failures: 0 };
    if (now < times.next) {
      return;
    }
    const fetching = this.fetchCounted({
      repository,
      folder,
      now,
      ...times,
    }).finally(() => {
      this.running.delete(folder);
    });
    this.running.set(folder, fetching);
    return fetching;
  }

  public onUpdated(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  public onFetchFailed(listener: (retryInMs: number) => void): () => void {
    this.failureListeners.add(listener);
    return () => {
      this.failureListeners.delete(listener);
    };
  }

  private async fetchCounted({
    repository,
    folder,
    now,
    failures,
  }: FetchTimes & Fetch & { now: number }): Promise<void> {
    this.fetches.set(folder, { next: now + FETCH_EVERY_MS, failures: 0 });
    let fetched = false;
    try {
      fetched = await this.fetch({ repository, folder });
    } finally {
      if (!fetched) {
        this.failed({ folder, failures });
      }
    }
    if (fetched) {
      for (const listener of this.listeners) {
        listener();
      }
    }
  }

  private failed({
    folder,
    failures,
  }: {
    folder: string;
    failures: number;
  }): void {
    const retryInMs = Math.min(FETCH_RETRY_MS * 2 ** failures, FETCH_EVERY_MS);
    this.fetches.set(folder, {
      next: this.clock.now().getTime() + retryInMs,
      failures: failures + 1,
    });
    for (const listener of this.failureListeners) {
      listener(retryInMs);
    }
  }

  private async fetch({ repository, folder }: Fetch): Promise<boolean> {
    const fetched =
      (await this.port.namespace(folder)) === null
        ? await this.port.clone({ repository, folder })
        : await this.port.update({ repository, folder });
    if (!fetched) {
      this.logger.warn("the organisation plugin could not be fetched", {
        repository,
      });
    }
    return fetched;
  }

  private async published(orgId: string): Promise<Published | null> {
    const session = (await this.server.connection(orgId))?.session ?? null;
    if (session === null) {
      return null;
    }
    return session.pluginRepository === null
      ? null
      : {
          orgId,
          repository: session.pluginRepository,
          organisation: session.organisation,
        };
  }

  private cloneOf({ orgId, repository }: Published): string {
    return join(this.clones(), orgId, ...repository.split("/"));
  }

  private clones(): string {
    return join(dirname(this.config.getSqlitePath()), CLONES_FOLDER);
  }
}
