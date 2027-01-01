import {
  type BeforeApplicationShutdown,
  Inject,
  Injectable,
  type OnModuleInit,
} from "@nestjs/common";
import { EventsHandler, type IEventHandler } from "@nestjs/cqrs";
import { CoalescedRun } from "@repo/core/libs/async/coalesced-run";
import type { ClockTimer } from "@repo/core/modules/clock/adapters/clock/clock.port";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import {
  COST_EXCHANGE_REPOSITORY,
  type CostExchangeRepositoryPort,
} from "@repo/core/modules/cost/database/cost-exchange/cost-exchange.repository.port";
import { CostExchangeAggregate } from "@repo/core/modules/cost/domain/cost-exchange/cost-exchange.aggregate";
import type { CostsWho } from "@repo/core/modules/cost/domain/cost-exchange/cost-exchange.types";
import { CostsSavedEvent } from "@repo/core/modules/cost/domain/cost-exchange/costs-saved.event";
import { receivedCostsOf } from "@repo/core/modules/cost/mappers/shared-cost.mapper";
import { CostOutboxService } from "@repo/core/modules/cost/services/cost-outbox/cost-outbox.service";
import { CostOwnerService } from "@repo/core/modules/cost/services/cost-owner/cost-owner.service";
import { CostWatchService } from "@repo/core/modules/cost/services/cost-watch/cost-watch.service";
import { DeviceStorageService } from "@repo/core/modules/device-storage/device-storage.service";
import { SendingChangedEvent } from "@repo/core/modules/device-storage/domain/sending-state/sending-changed.event";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import { ServerStateChangedEvent } from "@repo/core/modules/server/domain/server/server-state-changed.event";
import {
  ServerSessionEndedException,
  ServerTooManyAttemptsException,
  ServerUnreachableException,
} from "@repo/core/modules/server/domain/server/server.exceptions";
import { ServerService } from "@repo/core/modules/server/server.service";
import { OrganisationReachedEvent } from "@repo/core/modules/sync/domain/sync-organisation/organisation-reached.event";
import { ResendStartedEvent } from "@repo/core/modules/sync/domain/sync-organisation/resend-started.event";
import { COSTS_FEATURE } from "@repo/server-contract/protocol";

export const COSTS_SENT_EVERY_MS = 10_000;

const COSTS_PER_PAGE = 500;

interface Lane {
  readonly sending: CoalescedRun;
  readonly receiving: CoalescedRun;
  sentAt: number | null;
  timer: ClockTimer | null;
  announced: number;
  received: { cursor: number; who: CostsWho } | null;
  startsOver: boolean;
  resentAt: Date | null;
}

type CostSyncTrigger =
  | CostsSavedEvent
  | OrganisationReachedEvent
  | ResendStartedEvent
  | SendingChangedEvent
  | ServerStateChangedEvent;

@EventsHandler(
  CostsSavedEvent,
  OrganisationReachedEvent,
  ResendStartedEvent,
  SendingChangedEvent,
  ServerStateChangedEvent,
)
@Injectable()
export class CostSyncService
  implements
    IEventHandler<CostSyncTrigger>,
    OnModuleInit,
    BeforeApplicationShutdown
{
  private readonly logger: LoggerPort;
  private readonly lanes = new Map<string, Lane>();
  private closed = false;

  public constructor(
    @Inject(COST_EXCHANGE_REPOSITORY)
    private readonly exchanges: CostExchangeRepositoryPort,
    private readonly outbox: CostOutboxService,
    private readonly owners: CostOwnerService,
    private readonly server: ServerService,
    private readonly clock: ClockService,
    private readonly changes: CostWatchService,
    private readonly storage: DeviceStorageService,
    logging: LoggingService,
  ) {
    this.logger = logging.child({ context: "cost-sync" });
  }

  public onModuleInit(): void {
    this.storage.holdWith({
      kind: "costs",
      held: async (orgId) => ({
        count: await this.outbox.countWaiting(orgId),
        bytes: null,
      }),
    });
  }

  public async handle(event: CostSyncTrigger): Promise<void> {
    if (this.closed) {
      return;
    }
    if (event instanceof ServerStateChangedEvent) {
      if (!event.connected) {
        this.stop(event.orgId);
      }
      this.changes.changed();
      return;
    }
    if (event instanceof SendingChangedEvent) {
      const lane = this.lanes.get(event.orgId) ?? null;
      if (lane !== null) {
        await this.send(lane);
      }
      return;
    }
    if (event instanceof ResendStartedEvent) {
      const lane = this.laneOf(event.orgId);
      lane.resentAt = event.resentAt;
      await this.startOver(lane);
      return;
    }
    if (event instanceof OrganisationReachedEvent) {
      const lane = this.laneOf(event.orgId);
      lane.announced = event.cursor;
      lane.resentAt = event.resentAt;
      const exchange = await this.exchanges.getById(event.orgId);
      if (exchange?.misses(event.resentAt) === true) {
        await this.startOver(lane);
        return;
      }
      await this.send(lane);
      await lane.receiving.run();
      return;
    }
    await Promise.all([...this.lanes.values()].map((lane) => this.send(lane)));
  }

  public async beforeApplicationShutdown(): Promise<void> {
    this.closed = true;
    const lanes = [...this.lanes];
    for (const [orgId] of lanes) {
      this.stop(orgId);
    }
    await Promise.all(
      lanes.flatMap(([, lane]) => [lane.sending.run(), lane.receiving.run()]),
    );
  }

  private async startOver(lane: Lane): Promise<void> {
    lane.startsOver = true;
    await lane.receiving.run();
    await this.send(lane);
  }

  private async send(lane: Lane): Promise<void> {
    if (lane.timer !== null) {
      return;
    }
    const now = this.clock.now().getTime();
    const wait =
      lane.sentAt === null ? 0 : lane.sentAt + COSTS_SENT_EVERY_MS - now;
    if (wait <= 0) {
      await lane.sending.run();
    } else {
      this.sendIn(lane, Math.min(wait, COSTS_SENT_EVERY_MS));
    }
  }

  private sendIn(lane: Lane, wait: number): void {
    if (lane.timer !== null || ![...this.lanes.values()].includes(lane)) {
      return;
    }
    const at = new Date(this.clock.now().getTime() + wait);
    lane.timer = this.clock.timer(at, () => {
      lane.timer = null;
      void lane.sending.run();
      void lane.receiving.run();
    });
  }

  private laneOf(orgId: string): Lane {
    const known = this.lanes.get(orgId);
    if (known !== undefined) {
      return known;
    }
    const lane: Lane = {
      sending: new CoalescedRun(() =>
        this.attempt(orgId, () => this.sendAll(orgId, lane)),
      ),
      receiving: new CoalescedRun(() =>
        this.attempt(orgId, () => this.receiveAll(orgId, lane)),
      ),
      sentAt: null,
      timer: null,
      announced: 0,
      received: null,
      startsOver: false,
      resentAt: null,
    };
    this.lanes.set(orgId, lane);
    return lane;
  }

  private stop(orgId: string): void {
    this.lanes.get(orgId)?.timer?.cancel();
    this.lanes.delete(orgId);
  }

  private async attempt(
    orgId: string,
    work: () => Promise<void>,
  ): Promise<void> {
    try {
      await work();
    } catch (error) {
      const lane = this.lanes.get(orgId);
      if (
        error instanceof ServerTooManyAttemptsException &&
        lane !== undefined
      ) {
        this.sendIn(lane, error.retryAfterMs ?? COSTS_SENT_EVERY_MS);
      }
      if (
        error instanceof ServerTooManyAttemptsException ||
        error instanceof ServerUnreachableException ||
        error instanceof ServerSessionEndedException
      ) {
        this.logger.info("costs wait for the server", { err: error });
        return;
      }
      this.logger.error("costs could not be exchanged with the server", {
        err: error,
      });
    }
  }

  private async sendAll(orgId: string, lane: Lane): Promise<void> {
    for (;;) {
      const exchange = await this.exchangeWith(orgId);
      if (exchange === null) {
        return;
      }
      const forgotten = await this.outbox.toForget(orgId, COSTS_PER_PAGE);
      if (forgotten.tasks.length > 0) {
        const taskIds = forgotten.tasks.map(({ taskId }) => taskId);
        await this.server.callCosts({
          orgId,
          send: (costs, session) => costs.forget(session, { taskIds }),
        });
        await this.exchanges.forgotten(forgotten);
        continue;
      }
      if (!(await this.storage.takes(orgId, "costs"))) {
        return;
      }
      const { slots, sessions, sent } = await this.outbox.waiting(exchange, {
        limit: COSTS_PER_PAGE,
        withTitles: await this.storage.sends(orgId, "conversations"),
      });
      if (slots.length + sessions.length === 0) {
        return;
      }
      await this.server.callCosts({
        orgId,
        send: (costs, session) => costs.append(session, { slots, sessions }),
      });
      lane.sentAt = this.clock.now().getTime();
      await this.exchanges.sent(sent);
    }
  }

  private async receiveAll(orgId: string, lane: Lane): Promise<void> {
    const { announced } = lane;
    const known = await this.exchangeWith(orgId);
    if (known === null) {
      return;
    }
    const exchange = lane.startsOver
      ? await this.startedOver(known, lane.resentAt)
      : known;
    if (lane.startsOver) {
      lane.startsOver = false;
      lane.received = null;
    }
    const who = await this.readableIn(orgId);
    const readTo = exchange.cursor;
    if (exchange.who === "everyone" && who === "me") {
      exchange.narrow(this.clock.now());
      await this.exchanges.forgetOthers(exchange);
      this.changes.changed();
    }
    if (lane.received?.cursor === announced && lane.received.who === who) {
      exchange.checked(this.clock.now());
      await this.exchanges.save(exchange);
      return;
    }
    let after = exchange.cursorFor(who);
    let more = true;
    while (more) {
      const window = { after, limit: COSTS_PER_PAGE, who };
      const pulled = await this.server.callCosts({
        orgId,
        send: (costs, session) => costs.pull(session, window),
      });
      const now = await this.exchangeWith(orgId);
      if (now?.memberId !== exchange.memberId) {
        return;
      }
      const costs = receivedCostsOf(pulled);
      if (exchange.who === "everyone" && costs.who === "me") {
        exchange.narrow(this.clock.now());
        await this.exchanges.forgetOthers(exchange);
      }
      if (costs.cursor > readTo) {
        await this.owners.followForgotten(
          orgId,
          costs.forgotten
            .filter(({ memberId }) => memberId === exchange.memberId)
            .map(({ taskId }) => taskId),
        );
      }
      exchange.received(costs, this.clock.now());
      await this.exchanges.receive(exchange, costs);
      if (
        costs.slots.length + costs.sessions.length + costs.forgotten.length >
        0
      ) {
        this.changes.changed();
      }
      after = pulled.cursor;
      ({ more } = pulled);
    }
    lane.received = { cursor: announced, who };
  }

  private async exchangeWith(
    orgId: string,
  ): Promise<CostExchangeAggregate | null> {
    if (this.closed || !this.server.offers(orgId, COSTS_FEATURE)) {
      return null;
    }
    const membership = await this.server.membership(orgId);
    if (membership === null) {
      return null;
    }
    const { memberId } = membership;
    const known = await this.exchanges.getById(orgId);
    if (known?.memberId === memberId) {
      return known;
    }
    const opened = CostExchangeAggregate.open({
      orgId,
      memberId,
      resentAt: this.lanes.get(orgId)?.resentAt ?? null,
      at: this.clock.now(),
    });
    await this.exchanges.open(opened);
    return opened;
  }

  private async startedOver(
    { orgId, memberId }: CostExchangeAggregate,
    resentAt: Date | null,
  ): Promise<CostExchangeAggregate> {
    const opened = CostExchangeAggregate.open({
      orgId,
      memberId,
      resentAt,
      at: this.clock.now(),
    });
    await this.exchanges.openAgain(opened);
    return opened;
  }

  private async readableIn(orgId: string): Promise<CostsWho> {
    const role = (await this.server.connection(orgId))?.session.role ?? null;
    return role === "owner" || role === "admin" ? "everyone" : "me";
  }
}
