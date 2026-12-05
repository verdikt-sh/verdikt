import { dirname, join } from "node:path";

import { Inject, Injectable } from "@nestjs/common";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import { CoreConfigService } from "@repo/core/modules/config/config.service";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import {
  ORGANISATION_PLUGIN_PORT,
  type OrganisationPluginPort,
} from "@repo/core/modules/organisation-plugin/adapters/organisation-plugin/organisation-plugin.port";
import { ServerService } from "@repo/core/modules/server/server.service";

export interface OrganisationPluginFolder {
  path: string;
  namespace: string;
  repository: string;
  organisation: string;
}

interface Published {
  repository: string;
  organisation: string;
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
    private readonly config: CoreConfigService,
    private readonly clock: ClockService,
    logging: LoggingService,
  ) {
    this.logger = logging.child({ context: "organisation-plugin" });
  }

  public async folder(): Promise<OrganisationPluginFolder | null> {
    const published = await this.published();
    if (published === null) {
      return null;
    }
    const path = this.cloneOf(published.repository);
    const namespace = await this.port.namespace(path);
    return namespace === null ? null : { path, namespace, ...published };
  }

  public async refresh(): Promise<void> {
    const repository = (await this.published())?.repository ?? null;
    if (repository === null) {
      return;
    }
    const running = this.running.get(repository);
    if (running !== undefined) {
      return running;
    }
    const now = this.clock.now().getTime();
    const times = this.fetches.get(repository) ?? { next: now, failures: 0 };
    if (now < times.next) {
      return;
    }
    const fetching = this.fetchCounted({ repository, now, ...times }).finally(
      () => {
        this.running.delete(repository);
      },
    );
    this.running.set(repository, fetching);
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
    now,
    failures,
  }: FetchTimes & { repository: string; now: number }): Promise<void> {
    this.fetches.set(repository, { next: now + FETCH_EVERY_MS, failures: 0 });
    let fetched = false;
    try {
      fetched = await this.fetch(repository);
    } finally {
      if (!fetched) {
        this.failed({ repository, failures });
      }
    }
    if (fetched) {
      for (const listener of this.listeners) {
        listener();
      }
    }
  }

  private failed({
    repository,
    failures,
  }: {
    repository: string;
    failures: number;
  }): void {
    const retryInMs = Math.min(FETCH_RETRY_MS * 2 ** failures, FETCH_EVERY_MS);
    this.fetches.set(repository, {
      next: this.clock.now().getTime() + retryInMs,
      failures: failures + 1,
    });
    for (const listener of this.failureListeners) {
      listener(retryInMs);
    }
  }

  private async fetch(repository: string): Promise<boolean> {
    const folder = this.cloneOf(repository);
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

  private async published(): Promise<Published | null> {
    const identity = await this.server.current();
    return identity?.pluginRepository === null || identity === null
      ? null
      : {
          repository: identity.pluginRepository,
          organisation: identity.organisation,
        };
  }

  private cloneOf(repository: string): string {
    return join(
      dirname(this.config.getSqlitePath()),
      CLONES_FOLDER,
      ...repository.split("/"),
    );
  }
}
