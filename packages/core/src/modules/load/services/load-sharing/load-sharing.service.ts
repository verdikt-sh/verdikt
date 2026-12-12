import { Injectable } from "@nestjs/common";
import { EventsHandler, type IEventHandler } from "@nestjs/cqrs";
import { LoadSharerService } from "@repo/core/modules/load/services/load-sharer/load-sharer.service";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import { PreferenceChangedEvent } from "@repo/core/modules/preference/domain/preference/preference-changed.event";
import { ServerCheckedEvent } from "@repo/core/modules/server/domain/server/server-checked.event";
import { ServerService } from "@repo/core/modules/server/server.service";
import { INSIGHTS_FEATURE } from "@repo/server-contract/protocol";

type LoadSharingTrigger = ServerCheckedEvent | PreferenceChangedEvent;

@EventsHandler(ServerCheckedEvent, PreferenceChangedEvent)
@Injectable()
export class LoadSharingService implements IEventHandler<LoadSharingTrigger> {
  private readonly logger: LoggerPort;
  private latest: Promise<void> = Promise.resolve();

  public constructor(
    private readonly server: ServerService,
    private readonly sharers: LoadSharerService,
    logging: LoggingService,
  ) {
    this.logger = logging.child({ context: "load-sharing" });
  }

  public handle(trigger: LoadSharingTrigger): Promise<void> {
    if (
      trigger instanceof PreferenceChangedEvent &&
      trigger.name !== "loadSharing"
    ) {
      return Promise.resolve();
    }
    this.latest = this.tellAfter(this.latest, trigger);
    return this.latest;
  }

  private async tellAfter(
    earlier: Promise<void>,
    trigger: LoadSharingTrigger,
  ): Promise<void> {
    await earlier;
    try {
      for (const orgId of await this.toldBy(trigger)) {
        await this.tell(orgId);
      }
    } catch (error) {
      this.logger.warn("the servers to tell could not be read", { err: error });
    }
  }

  private async toldBy(trigger: LoadSharingTrigger): Promise<string[]> {
    return trigger instanceof ServerCheckedEvent
      ? [trigger.orgId]
      : (await this.server.connections()).map(({ orgId }) => orgId);
  }

  private async tell(orgId: string): Promise<void> {
    try {
      if (await this.mayTell(orgId)) {
        const shares = (await this.sharers.sharer())?.organisationId === orgId;
        await this.server.callLoad({
          orgId,
          send: (load, session) => load.share(session, shares),
        });
      }
    } catch (error) {
      this.logger.warn(
        "the server could not be told whether the load is shared",
        { orgId, err: error },
      );
    }
  }

  private async mayTell(orgId: string): Promise<boolean> {
    return (
      (await this.server.connection(orgId))?.link === "reachable" &&
      this.server.offers(orgId, INSIGHTS_FEATURE)
    );
  }
}
