import { Inject, Injectable } from "@nestjs/common";
import { EventBus, EventsHandler, type IEventHandler } from "@nestjs/cqrs";
import { KeyedQueue } from "@repo/core/libs/async/keyed-queue";
import {
  VersionedJsonException,
  VersionedJsonFromNewerVersionException,
} from "@repo/core/libs/exceptions/exception";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import {
  SENDING_STATE_REPOSITORY,
  type SendingStateRepositoryPort,
} from "@repo/core/modules/device-storage/database/sending-state/sending-state.repository.port";
import { SendRulesChangedEvent } from "@repo/core/modules/device-storage/domain/send-rules/send-rules-changed.event";
import { SendingChangedEvent } from "@repo/core/modules/device-storage/domain/sending-state/sending-changed.event";
import {
  type KindAnswer,
  SendingStateAggregate,
} from "@repo/core/modules/device-storage/domain/sending-state/sending-state.aggregate";
import { StorageChoicesChangedEvent } from "@repo/core/modules/device-storage/domain/storage-choices/storage-choices-changed.event";
import {
  type SendingAnswer,
  SendingService,
  type SendKind,
} from "@repo/core/modules/device-storage/services/sending/sending.service";
import { StorageChoicesService } from "@repo/core/modules/device-storage/services/storage-choices/storage-choices.service";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import { ServerCheckedEvent } from "@repo/core/modules/server/domain/server/server-checked.event";
import { ServerStateChangedEvent } from "@repo/core/modules/server/domain/server/server-state-changed.event";
import { ServerService } from "@repo/core/modules/server/server.service";
import { SEND_RULES_FEATURE } from "@repo/server-contract/protocol";
import { SEND_KINDS } from "@repo/server-contract/send-rule";

export interface PastSent {
  orgId: string;
  kind: SendKind;
  asked: number;
}

type SendingTrigger =
  | SendRulesChangedEvent
  | StorageChoicesChangedEvent
  | ServerCheckedEvent
  | ServerStateChangedEvent;

interface Connection {
  announced: string | null;
  announcedIn: number | null;
}

type HeldState = SendingStateAggregate | "unreadable" | null;

type Answers = Record<SendKind, SendingAnswer>;

@EventsHandler(
  SendRulesChangedEvent,
  StorageChoicesChangedEvent,
  ServerCheckedEvent,
  ServerStateChangedEvent,
)
@Injectable()
export class SendingStateService implements IEventHandler<SendingTrigger> {
  private readonly turns = new KeyedQueue();
  private readonly reports = new KeyedQueue();
  private readonly held = new Map<string, SendingStateAggregate>();
  private readonly connected = new Map<string, Connection>();
  private readonly reported = new WeakMap<Connection, string>();

  public constructor(
    @Inject(SENDING_STATE_REPOSITORY)
    private readonly states: SendingStateRepositoryPort,
    private readonly sending: SendingService,
    private readonly choices: StorageChoicesService,
    private readonly server: ServerService,
    private readonly clock: ClockService,
    private readonly events: EventBus,
    private readonly logger: LoggingService,
  ) {}

  public async handle(trigger: SendingTrigger): Promise<void> {
    try {
      if (trigger instanceof ServerStateChangedEvent && !trigger.connected) {
        this.connected.delete(trigger.orgId);
        await this.left(trigger.orgId);
        return;
      }
      const orgIds =
        trigger instanceof StorageChoicesChangedEvent
          ? (await this.server.connections()).map(({ orgId }) => orgId)
          : [trigger.orgId];
      await Promise.all(orgIds.map((orgId) => this.follow(orgId)));
    } catch (error) {
      this.logger.warn("the organizations to send to could not be read", {
        err: error,
      });
    }
  }

  public async since(orgId: string, kind: SendKind): Promise<Date | null> {
    return (await this.current(orgId))?.since(kind) ?? null;
  }

  public async pastOwed(orgId: string, kind: SendKind): Promise<number | null> {
    return (await this.current(orgId))?.pastOwed(kind) ?? null;
  }

  public async followMember(orgId: string | null): Promise<void> {
    if (orgId !== null) {
      await this.current(orgId);
    }
  }

  public pastSent({ orgId, kind, asked }: PastSent): Promise<void> {
    return this.changeHeld(orgId, (held) =>
      held.withPastSent({ kind, asked }, this.clock.now()),
    );
  }

  private left(orgId: string): Promise<void> {
    return this.changeHeld(orgId, (held) => held.left(this.clock.now()));
  }

  private changeHeld(
    orgId: string,
    change: (held: SendingStateAggregate) => SendingStateAggregate | null,
  ): Promise<void> {
    return this.turns.run(orgId, async () => {
      const held = await this.read(orgId);
      const next = held === null || held === "unreadable" ? null : change(held);
      if (next !== null) {
        await this.keep(next);
      }
    });
  }

  private async follow(orgId: string): Promise<void> {
    try {
      await this.current(orgId);
      const connection = this.connectionOf(orgId);
      if (!(await this.sending.areRulesRead(orgId))) {
        connection.announced = null;
        return;
      }
      const answers = await this.sending.answers(orgId);
      const said = this.said(
        answers,
        (await this.choices.neverSentTo(orgId)) ?? [],
      );
      const freshIn = this.sending.areRulesFresh(orgId)
        ? (this.server.reachOf(orgId)?.id ?? null)
        : null;
      const canLeaveAgain =
        freshIn !== null && connection.announcedIn !== freshIn;
      if (connection.announced !== said || canLeaveAgain) {
        connection.announced = said;
        connection.announcedIn = freshIn ?? connection.announcedIn;
        this.events.publish(new SendingChangedEvent(orgId));
      }
      if (freshIn !== null) {
        await this.reports.run(orgId, () => this.report(orgId, connection));
      }
    } catch (error) {
      this.logger.warn("what is sent to an organization was not followed", {
        orgId,
        err: error,
      });
    }
  }

  private connectionOf(orgId: string): Connection {
    const known = this.connected.get(orgId) ?? null;
    if (known !== null) {
      return known;
    }
    const connection: Connection = { announced: null, announcedIn: null };
    this.connected.set(orgId, connection);
    return connection;
  }

  private said(answers: Answers, neverSent: readonly string[]): string {
    return JSON.stringify([
      SEND_KINDS.map((kind) => [
        kind,
        answers[kind].sends,
        answers[kind].rule,
        answers[kind].isFull,
      ]),
      neverSent,
    ]);
  }

  private async report(orgId: string, connection: Connection): Promise<void> {
    if (
      !this.server.offers(orgId, SEND_RULES_FEATURE) ||
      (await this.server.connection(orgId))?.link !== "reachable"
    ) {
      return;
    }
    const answers = await this.sending.answers(orgId);
    const sends = SEND_KINDS.map((kind) => ({
      kind,
      sends: answers[kind].sends,
    }));
    const said = JSON.stringify(sends);
    if (this.reported.get(connection) === said) {
      return;
    }
    await this.server.offered.sending({
      orgId,
      send: (sending, session) => sending.report(session, sends),
      refusals: {},
    });
    this.reported.set(connection, said);
  }

  private current(orgId: string): Promise<SendingStateAggregate | null> {
    return this.turns.run(orgId, async () => {
      const membership = await this.server.membership(orgId);
      if (membership === null) {
        return null;
      }
      const { memberId } = membership;
      const read = await this.read(orgId);
      const held = read === "unreadable" ? null : read;
      if (read === "unreadable") {
        await this.takeBackLoad(orgId);
      } else if (held !== null && held.memberId !== memberId) {
        await this.forgetChoices(orgId);
      }
      const answers = this.readable(await this.sending.answers(orgId));
      if (answers.length < SEND_KINDS.length && held?.memberId !== memberId) {
        return null;
      }
      const at = this.clock.now();
      const next =
        held === null
          ? SendingStateAggregate.of({ orgId, memberId, answers, at })
          : held.followed({ memberId, answers, at });
      if (next === null) {
        return held;
      }
      await this.keep(next);
      return next;
    });
  }

  private readable(answers: Answers): KindAnswer[] {
    return SEND_KINDS.flatMap((kind) => {
      const { sends, rule, isFull, decidedBy } = answers[kind];
      return decidedBy === "unreadable" ? [] : [{ kind, sends, rule, isFull }];
    });
  }

  private async forgetChoices(orgId: string): Promise<void> {
    const own = (await this.choices.read())?.organisations[orgId]?.send ?? {};
    const send = SEND_KINDS.filter((kind) => own[kind] !== undefined);
    if (send.length > 0) {
      await this.choices.change({
        type: "inherit",
        scope: orgId,
        keep: [],
        send,
      });
    }
  }

  private async takeBackLoad(orgId: string): Promise<void> {
    const choices = await this.choices.read();
    const own = choices?.organisations[orgId]?.send.load ?? null;
    if (own ?? choices?.defaults.send.load ?? false) {
      await this.choices.change({
        type: "choose",
        scope: orgId,
        keep: {},
        send: { load: false },
      });
    }
  }

  private async read(orgId: string): Promise<HeldState> {
    const held = this.held.get(orgId) ?? null;
    if (held !== null) {
      return held;
    }
    const read = await this.stored(orgId);
    if (read !== null && read !== "unreadable") {
      this.held.set(orgId, read);
    }
    return read;
  }

  private async stored(orgId: string): Promise<HeldState> {
    try {
      return await this.states.getById(orgId);
    } catch (error) {
      if (
        !(
          error instanceof VersionedJsonException ||
          error instanceof VersionedJsonFromNewerVersionException
        )
      ) {
        throw error;
      }
      this.logger.error(
        "what was sent to an organization is unreadable, so it starts over and the load waits for a new yes",
        { orgId, err: error },
      );
      return "unreadable";
    }
  }

  private async keep(state: SendingStateAggregate): Promise<void> {
    await this.states.save(state);
    this.held.set(state.orgId, state);
  }
}
