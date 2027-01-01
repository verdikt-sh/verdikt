import { Injectable } from "@nestjs/common";
import { EventsHandler, type IEventHandler } from "@nestjs/cqrs";
import { SendingChangedEvent } from "@repo/core/modules/device-storage/domain/sending-state/sending-changed.event";
import { LoadSharerService } from "@repo/core/modules/load/services/load-sharer/load-sharer.service";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import { ServerCheckedEvent } from "@repo/core/modules/server/domain/server/server-checked.event";
import { ServerService } from "@repo/core/modules/server/server.service";
import { INSIGHTS_FEATURE } from "@repo/server-contract/protocol";

type LoadSharingTrigger = ServerCheckedEvent | SendingChangedEvent;

@EventsHandler(ServerCheckedEvent, SendingChangedEvent)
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

  public handle({ orgId }: LoadSharingTrigger): Promise<void> {
    this.latest = this.tellAfter(this.latest, orgId);
    return this.latest;
  }

  private async tellAfter(
    earlier: Promise<void>,
    orgId: string,
  ): Promise<void> {
    await earlier;
    await this.tell(orgId);
  }

  private async tell(orgId: string): Promise<void> {
    try {
      if (await this.mayTell(orgId)) {
        const shares = (await this.sharers.sharerWith(orgId)) !== null;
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
