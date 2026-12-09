import {
  Injectable,
  type OnApplicationBootstrap,
  type OnApplicationShutdown,
} from "@nestjs/common";
import { EventsHandler, type IEventHandler } from "@nestjs/cqrs";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import {
  FETCH_EVERY_MS,
  OrganisationPluginService,
} from "@repo/core/modules/organisation-plugin/organisation-plugin.service";
import { ServerStateChangedEvent } from "@repo/core/modules/server/domain/server/server-state-changed.event";
import { OrganisationLeftEvent } from "@repo/core/modules/sync/domain/sync-organisation/organisation-left.event";

type RefreshEvent = ServerStateChangedEvent | OrganisationLeftEvent;

@Injectable()
@EventsHandler(ServerStateChangedEvent, OrganisationLeftEvent)
export class PluginRefreshService
  implements
    IEventHandler<RefreshEvent>,
    OnApplicationBootstrap,
    OnApplicationShutdown
{
  private timer: ReturnType<typeof setInterval> | null = null;
  private retry: ReturnType<typeof setTimeout> | null = null;
  private stopped = false;
  private readonly logger: LoggerPort;

  public constructor(
    private readonly plugins: OrganisationPluginService,
    logging: LoggingService,
  ) {
    this.logger = logging.child({ context: "organisation-plugin" });
    this.plugins.onFetchFailed((retryInMs) => {
      this.retryAfter(retryInMs);
    });
  }

  public onApplicationBootstrap(): void {
    this.plugins
      .sweep()
      .catch((error: unknown) => {
        this.logger.warn("the plugins of organisations left stay on disk", {
          err: error,
        });
      })
      .finally(() => {
        this.request();
      });
    this.timer = setInterval(() => {
      this.request();
    }, FETCH_EVERY_MS);
    this.timer.unref();
  }

  public onApplicationShutdown(): void {
    this.stopped = true;
    if (this.retry !== null) {
      clearTimeout(this.retry);
      this.retry = null;
    }
    if (this.timer !== null) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  public handle(event: RefreshEvent): void {
    if (event instanceof OrganisationLeftEvent) {
      this.plugins.forget(event.orgId).catch((error: unknown) => {
        this.logger.warn("the plugin of an organisation left stays on disk", {
          err: error,
        });
      });
      return;
    }
    this.request();
  }

  public request(): void {
    this.plugins.refresh().catch((error: unknown) => {
      this.logger.warn("the organisation plugin could not be refreshed", {
        err: error,
      });
    });
  }

  private retryAfter(retryInMs: number): void {
    if (this.stopped) {
      return;
    }
    if (this.retry !== null) {
      clearTimeout(this.retry);
    }
    this.retry = setTimeout(() => {
      this.retry = null;
      this.request();
    }, retryInMs);
    this.retry.unref();
  }
}
