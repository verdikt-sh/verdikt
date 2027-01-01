import { Injectable } from "@nestjs/common";
import { EventBus, EventsHandler, type IEventHandler } from "@nestjs/cqrs";
import { KeyedQueue } from "@repo/core/libs/async/keyed-queue";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import {
  SendRuleChangedException,
  SendRuleRefusedException,
} from "@repo/core/modules/device-storage/domain/device-storage/device-storage.exceptions";
import { SendRulesChangedEvent } from "@repo/core/modules/device-storage/domain/send-rules/send-rules-changed.event";
import { SendRulesAggregate } from "@repo/core/modules/device-storage/domain/send-rules/send-rules.aggregate";
import type {
  MemberSendCoverage,
  SendRuleChange,
  SendRuleSet,
  ServerSendRules,
} from "@repo/core/modules/device-storage/domain/send-rules/send-rules.types";
import { SendingService } from "@repo/core/modules/device-storage/services/sending/sending.service";
import { StorageChangesService } from "@repo/core/modules/device-storage/services/storage-changes/storage-changes.service";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import { ServerCheckedEvent } from "@repo/core/modules/server/domain/server/server-checked.event";
import { ServerStateChangedEvent } from "@repo/core/modules/server/domain/server/server-state-changed.event";
import { ServerNotAllowedException } from "@repo/core/modules/server/domain/server/server.exceptions";
import { ServerService } from "@repo/core/modules/server/server.service";
import { StorageSeqPulledEvent } from "@repo/core/modules/sync/domain/sync-organisation/storage-seq-pulled.event";
import { SEND_RULES_FEATURE } from "@repo/server-contract/protocol";

export interface SetSendRuleInput extends SendRuleChange {
  orgId: string;
}

function notAllowed(): ServerNotAllowedException {
  return new ServerNotAllowedException("The server no longer allows this");
}

type SendRulesTrigger =
  | ServerCheckedEvent
  | ServerStateChangedEvent
  | StorageSeqPulledEvent;

@EventsHandler(
  ServerCheckedEvent,
  ServerStateChangedEvent,
  StorageSeqPulledEvent,
)
@Injectable()
export class SendRulesService implements IEventHandler<SendRulesTrigger> {
  private readonly turns = new KeyedQueue();
  private readonly waiting = new Map<string, Promise<void>>();
  private readonly withoutRules = new Set<string>();

  public constructor(
    private readonly server: ServerService,
    private readonly sending: SendingService,
    private readonly shown: StorageChangesService,
    private readonly clock: ClockService,
    private readonly events: EventBus,
    private readonly logger: LoggingService,
  ) {}

  public async handle(trigger: SendRulesTrigger): Promise<void> {
    const { orgId } = trigger;
    try {
      if (
        trigger instanceof ServerStateChangedEvent &&
        !(await this.isToRead(orgId))
      ) {
        return;
      }
      if (this.server.offers(orgId, SEND_RULES_FEATURE)) {
        await this.refresh(orgId);
      } else if (this.server.releaseOf(orgId) !== null) {
        await this.forget(orgId);
      }
    } catch (error) {
      this.warnUnread(orgId, error);
    }
  }

  public async set({
    orgId,
    kind,
    rule,
    revision,
  }: SetSendRuleInput): Promise<SendRuleSet> {
    const sent = this.server.offered.sending({
      orgId,
      send: (sending, session) =>
        sending.setRule(session, { kind, rule, revision }),
      refusals: {
        forbidden: notAllowed,
        "rule-changed": () =>
          new SendRuleChangedException("The rule changed since it was read"),
        "rule-refused": () =>
          new SendRuleRefusedException("The server refuses this rule"),
      },
    });
    let set: SendRuleSet;
    try {
      set = await sent;
    } catch (error) {
      if (error instanceof SendRuleChangedException) {
        await this.refreshOrWarn(orgId);
      }
      throw error;
    }
    await this.refreshOrWarn(orgId);
    return { revision: set.revision };
  }

  public coverage(orgId: string): Promise<MemberSendCoverage[]> {
    return this.server.offered.sending({
      orgId,
      send: (sending, session) => sending.coverage(session),
      refusals: { forbidden: notAllowed },
    });
  }

  private async isToRead(orgId: string): Promise<boolean> {
    const connection = await this.server.connection(orgId);
    if (connection?.link !== "reachable" || this.sending.areRulesFresh(orgId)) {
      return false;
    }
    if (this.server.offers(orgId, SEND_RULES_FEATURE)) {
      return true;
    }
    await this.server.checkOffer(orgId);
    return false;
  }

  private async refreshOrWarn(orgId: string): Promise<void> {
    try {
      await this.refresh(orgId);
    } catch (error) {
      this.warnUnread(orgId, error);
    }
  }

  private warnUnread(orgId: string, error: unknown): void {
    this.logger.warn("the send rules of an organisation could not be read", {
      orgId,
      err: error,
    });
  }

  private forget(orgId: string): Promise<void> {
    this.waiting.delete(orgId);
    return this.turns.run(orgId, async () => {
      const isNews = !this.withoutRules.has(orgId);
      this.withoutRules.add(orgId);
      if ((await this.sending.rulesOf(orgId)) === null) {
        if (isNews) {
          this.shown.changed("rules");
        }
        return;
      }
      await this.sending.forget(orgId);
      this.tell(orgId);
    });
  }

  private tell(orgId: string): void {
    this.shown.changed("rules");
    this.events.publish(new SendRulesChangedEvent(orgId));
  }

  private refresh(orgId: string): Promise<void> {
    const waiting = this.waiting.get(orgId);
    if (waiting !== undefined) {
      return waiting;
    }
    const turn = this.turns.run(orgId, async () => {
      if (this.waiting.get(orgId) === turn) {
        this.waiting.delete(orgId);
      }
      let readIn: number | null = null;
      const read = await this.server.offered.sending({
        orgId,
        send: (sending, session) => {
          readIn = this.server.reachOf(orgId)?.id ?? null;
          return sending.rules(session);
        },
        refusals: {},
      });
      await this.follow(orgId, { read, readIn });
    });
    this.waiting.set(orgId, turn);
    return turn;
  }

  private async follow(
    orgId: string,
    { read, readIn }: { read: ServerSendRules; readIn: number | null },
  ): Promise<void> {
    const at = this.clock.now();
    const held = await this.sending.rulesOf(orgId);
    const next =
      held instanceof SendRulesAggregate
        ? held.followed(read, at)
        : SendRulesAggregate.of({ orgId, read, at });
    if (next !== null) {
      await this.sending.keep(next);
    }
    const wereFresh = this.sending.areRulesFresh(orgId);
    if (readIn !== null) {
      this.sending.readDuring(orgId, readIn);
    }
    if (next !== null) {
      this.tell(orgId);
    } else if (!wereFresh) {
      this.events.publish(new SendRulesChangedEvent(orgId));
    }
  }
}
