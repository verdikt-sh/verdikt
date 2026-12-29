import { Injectable } from "@nestjs/common";
import { EventsHandler, type IEventHandler } from "@nestjs/cqrs";
import { AgentAccountSignOutSettledEvent } from "@repo/core/modules/agent-account/domain/agent-account-sign-out-settled.event";
import { AgentAccountSignedOutEvent } from "@repo/core/modules/agent-account/domain/agent-account-signed-out.event";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import { TroubleTextDomainService } from "@repo/core/modules/notification/domain/services/trouble-text/trouble-text.domain-service";
import { NotificationDeliveryService } from "@repo/core/modules/notification/services/notification-delivery/notification-delivery.service";

type AccountEvent =
  | AgentAccountSignedOutEvent
  | AgentAccountSignOutSettledEvent;

@EventsHandler(AgentAccountSignedOutEvent, AgentAccountSignOutSettledEvent)
@Injectable()
export class AccountNotificationService implements IEventHandler<AccountEvent> {
  private readonly logger: LoggerPort;

  public constructor(
    private readonly texts: TroubleTextDomainService,
    private readonly delivery: NotificationDeliveryService,
    logging: LoggingService,
  ) {
    this.logger = logging.child({ context: "notification" });
  }

  public async handle(event: AccountEvent): Promise<void> {
    const accountId =
      event instanceof AgentAccountSignedOutEvent
        ? event.props.accountId
        : event.accountId;
    const id = this.texts.signedOutId(accountId);
    try {
      await this.delivery.inOrder(id, () =>
        event instanceof AgentAccountSignedOutEvent
          ? this.told(event)
          : this.delivery.clear({ kind: "notification", id }),
      );
    } catch (error) {
      this.logger.error("a signed-out agent account could not be told", {
        accountId,
        err: error,
      });
    }
  }

  private async told({ props }: AgentAccountSignedOutEvent): Promise<void> {
    if (!(await this.delivery.isWanted("agent-signed-out"))) {
      return;
    }
    await this.delivery.deliver({
      event: "agent-signed-out",
      detail: null,
      ask: null,
      notification: this.texts.signedOut({
        ...props,
        sound: await this.delivery.sound(),
      }),
    });
  }
}
