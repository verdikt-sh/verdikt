import {
  type BeforeApplicationShutdown,
  Inject,
  Injectable,
  type OnApplicationBootstrap,
} from "@nestjs/common";
import { EventsHandler, type IEventHandler } from "@nestjs/cqrs";
import { CoalescedRun } from "@repo/core/libs/async/coalesced-run";
import { eventLoopTurn } from "@repo/core/libs/async/event-loop-turn";
import { inTime } from "@repo/core/libs/async/in-time";
import type { ClockTimer } from "@repo/core/modules/clock/adapters/clock/clock.port";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import {
  type DeviceStorageChoices,
  DeviceStorageService,
} from "@repo/core/modules/device-storage/device-storage.service";
import { StorageChoicesChangedEvent } from "@repo/core/modules/device-storage/domain/storage-choices/storage-choices-changed.event";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import { ServerStateChangedEvent } from "@repo/core/modules/server/domain/server/server-state-changed.event";
import {
  STORAGE_MOVE_REPOSITORY,
  type StorageMoveRepositoryPort,
} from "@repo/core/modules/storage-move/database/storage-move/storage-move.repository.port";
import { REASON_FACTS } from "@repo/core/modules/storage-move/domain/storage-move/reason-facts.catalog";
import type { StorageMoveAggregate } from "@repo/core/modules/storage-move/domain/storage-move/storage-move.aggregate";
import { MoveRuleService } from "@repo/core/modules/storage-move/services/move-rule/move-rule.service";
import { MovedItemsService } from "@repo/core/modules/storage-move/services/moved-items/moved-items.service";
import { MovedMarksService } from "@repo/core/modules/storage-move/services/moved-marks/moved-marks.service";
import { ProvenFilesService } from "@repo/core/modules/storage-move/services/proven-files/proven-files.service";
import type {
  ArchivedMovable,
  MovableItems,
} from "@repo/core/modules/storage-move/services/storage-move-step/movable-kind.types";
import { StorageMoveStepService } from "@repo/core/modules/storage-move/services/storage-move-step/storage-move-step.service";
import { OrganisationLeftEvent } from "@repo/core/modules/sync/domain/sync-organisation/organisation-left.event";
import { ServerRolledBackEvent } from "@repo/core/modules/sync/domain/sync-organisation/server-rolled-back.event";
import { SyncService } from "@repo/core/modules/sync/sync.service";
import { TaskRestoredEvent } from "@repo/core/modules/task/domain/task/task-restored.event";
import { TaskService } from "@repo/core/modules/task/task.service";

const FIRST_AFTER_MS = 120_000;

const EVERY_MS = 3_600_000;

const SHUTDOWN_WAIT_MS = 5000;

type MovingEvent =
  | OrganisationLeftEvent
  | ServerRolledBackEvent
  | ServerStateChangedEvent
  | StorageChoicesChangedEvent
  | TaskRestoredEvent;

interface Passed {
  kind: MovableItems;
  choices: DeviceStorageChoices;
}

@EventsHandler(
  OrganisationLeftEvent,
  ServerRolledBackEvent,
  ServerStateChangedEvent,
  StorageChoicesChangedEvent,
  TaskRestoredEvent,
)
@Injectable()
export class StorageMovingService
  implements
    IEventHandler<MovingEvent>,
    OnApplicationBootstrap,
    BeforeApplicationShutdown
{
  private readonly logger: LoggerPort;
  private readonly passes = new CoalescedRun(() => this.pass());
  private latest: Promise<void> = Promise.resolve();
  private timer: ClockTimer | null = null;
  private readonly stopped = new Map<string, number>();
  private readonly leavingNow = new Map<string, Promise<void>>();
  private isClosed = false;

  public constructor(
    @Inject(STORAGE_MOVE_REPOSITORY)
    private readonly moves: StorageMoveRepositoryPort,
    private readonly items: MovedItemsService,
    private readonly files: ProvenFilesService,
    private readonly step: StorageMoveStepService,
    private readonly rule: MoveRuleService,
    private readonly marks: MovedMarksService,
    private readonly storage: DeviceStorageService,
    private readonly sync: SyncService,
    private readonly tasks: TaskService,
    private readonly clock: ClockService,
    logging: LoggingService,
  ) {
    this.logger = logging.child({ context: "storage-move" });
  }

  public async onApplicationBootstrap(): Promise<void> {
    await this.recover();
    this.plan(FIRST_AFTER_MS);
  }

  public async handle(event: MovingEvent): Promise<void> {
    if (event instanceof OrganisationLeftEvent) {
      await this.forget(event.orgId);
      this.storage.changed("moves");
      return;
    }
    if (event instanceof ServerStateChangedEvent) {
      this.storage.changed("moves");
    }
    if (this.isOnline(event)) {
      void this.run();
    }
  }

  public async beforeApplicationShutdown(): Promise<void> {
    this.isClosed = true;
    this.timer?.cancel();
    await inTime(this.latest, SHUTDOWN_WAIT_MS);
  }

  public run(): Promise<void> {
    if (!this.isClosed) {
      this.latest = this.passes.run().catch((error: unknown) => {
        this.logger.error("a pass over what moves to a server failed", {
          err: error,
        });
      });
    }
    return this.latest;
  }

  public async whileNothingLeaves<Result>(
    orgId: string,
    work: () => Promise<Result>,
  ): Promise<Result> {
    this.stopped.set(orgId, (this.stopped.get(orgId) ?? 0) + 1);
    try {
      await this.leavingNow.get(orgId);
      for (const move of await this.items.leavingOfOrganisation(orgId)) {
        await this.recovered(move);
      }
      return await work();
    } finally {
      const others = (this.stopped.get(orgId) ?? 1) - 1;
      if (others === 0) {
        this.stopped.delete(orgId);
      } else {
        this.stopped.set(orgId, others);
      }
    }
  }

  private async forget(orgId: string): Promise<void> {
    for (const move of await this.items.leavingOfOrganisation(orgId)) {
      await this.recovered(move);
    }
    for (const { id } of await this.items.ofOrganisation(orgId)) {
      const move = await this.moves.getById(id);
      if (
        move !== null &&
        move.state !== "leaving" &&
        (await this.isKeptAgain(move))
      ) {
        await this.moves.delete(move);
      }
    }
  }

  private async isKeptAgain(move: StorageMoveAggregate): Promise<boolean> {
    try {
      if (await this.items.isStillHere(move)) {
        await this.items.bringBack(move);
      }
      return true;
    } catch (error) {
      this.logger.error("a conversation could not be kept here again", {
        itemId: move.itemId,
        err: error,
      });
      return false;
    }
  }

  private isOnline(event: MovingEvent): boolean {
    return !(event instanceof ServerStateChangedEvent) || event.connected;
  }

  private plan(afterMs: number): void {
    if (this.isClosed) {
      return;
    }
    const at = new Date(this.clock.now().getTime() + afterMs);
    this.timer = this.clock.timer(at, () => {
      void this.run().finally(() => {
        this.plan(EVERY_MS);
      });
    });
  }

  private async recover(): Promise<void> {
    try {
      for (const move of await this.moves.findAll()) {
        await this.recovered(move);
      }
    } catch (error) {
      this.logger.error("the moves the app was stopped in were not read", {
        err: error,
      });
    }
  }

  private async recovered(move: StorageMoveAggregate): Promise<boolean> {
    try {
      await this.items.inTurn(move, () =>
        this.step.recover(this.items.of(move.kind), move),
      );
      return true;
    } catch (error) {
      this.logger.error("a move that was cut could not be ended", {
        kind: move.kind,
        itemId: move.itemId,
        err: error,
      });
      return false;
    }
  }

  private async pass(): Promise<void> {
    const choices = await this.storage.choices();
    if (choices !== null) {
      for (const kind of this.items.all()) {
        await this.passOver({ kind, choices });
      }
    }
    if (!this.isClosed) {
      await this.sync.resumeReturns();
      await this.marks.settle();
    }
    this.storage.changed("moves");
  }

  private async leaving<Result>(
    orgId: string,
    work: Promise<Result>,
  ): Promise<Result> {
    this.leavingNow.set(
      orgId,
      work.then(
        () => undefined,
        () => undefined,
      ),
    );
    try {
      return await work;
    } finally {
      this.leavingNow.delete(orgId);
    }
  }

  private async passOver({ kind, choices }: Passed): Promise<void> {
    const { known, cut } = await this.knownOf(kind);
    const concerned = new Map(
      (await kind.archived())
        .filter(
          (one) =>
            !cut.has(one.item.itemId) && this.rule.concerns(choices, one),
        )
        .map((one) => [one.item.itemId, one]),
    );
    await this.reconcile(known, { kind, choices, concerned });
    const waitsForSend: ArchivedMovable[] = [];
    for (const one of concerned.values()) {
      if ((await this.advance(kind, one)) === "sent") {
        waitsForSend.push(one);
      }
    }
    for (const one of waitsForSend) {
      await this.advance(kind, one);
    }
  }

  private async knownOf({ kind }: MovableItems): Promise<{
    known: StorageMoveAggregate[];
    cut: ReadonlySet<string>;
  }> {
    const known: StorageMoveAggregate[] = [];
    const cut = new Set<string>();
    for (const move of await this.moves.findAll()) {
      if (move.kind !== kind) {
        continue;
      }
      if (move.state !== "leaving" || (await this.recovered(move))) {
        known.push(move);
      } else {
        cut.add(move.itemId);
      }
    }
    return { known, cut };
  }

  private async advance(
    kind: MovableItems,
    { item }: ArchivedMovable,
  ): Promise<"done" | "sent"> {
    if (this.isClosed) {
      return "done";
    }
    await eventLoopTurn();
    if (this.stopped.has(item.orgId)) {
      return "done";
    }
    const advancing = this.items.inTurn(item, async () =>
      this.step.advance(kind, {
        item,
        known: await this.moves.getByItem(item),
        isAsked: () => this.rule.isAsked(item),
        rolledBackAt: () => this.sync.rolledBackAt(item.orgId),
      }),
    );
    try {
      const move = await this.leaving(item.orgId, advancing);
      const { reason } = move;
      if (move.isMoved) {
        this.storage.remeasure(kind.kind);
        this.storage.changed("moves");
      }
      return kind.sending !== null &&
        reason !== null &&
        REASON_FACTS[reason].answeredBySending !== null
        ? "sent"
        : "done";
    } catch (error) {
      this.logger.warn("an item could not be moved to the server", {
        kind: item.kind,
        itemId: item.itemId,
        err: error,
      });
      return "done";
    }
  }

  private async reconcile(
    known: readonly StorageMoveAggregate[],
    {
      kind,
      choices,
      concerned,
    }: Passed & { concerned: ReadonlyMap<string, ArchivedMovable> },
  ): Promise<void> {
    if (known.length === 0) {
      return;
    }
    const here = await kind.here(known.map(({ itemId }) => itemId));
    const takesAgentFiles = choices.removeAgentFiles;
    for (const { id, kind: name, itemId } of known) {
      await this.items.inTurn({ kind: name, itemId }, async () => {
        const move = await this.moves.getById(id);
        if (move !== null) {
          await this.settled(move, {
            isHere: here.has(itemId),
            isConcerned: concerned.has(itemId),
          });
        }
      });
      const isBack = here.has(itemId);
      if (
        isBack ||
        takesAgentFiles ||
        !(await this.isArchived(known, itemId))
      ) {
        await this.bringBackIfNeeded(id, {
          kind,
          takesAgentFiles,
          isBack,
        });
      }
    }
  }

  private async settled(
    move: StorageMoveAggregate,
    { isHere, isConcerned }: { isHere: boolean; isConcerned: boolean },
  ): Promise<void> {
    const at = this.clock.now();
    if (move.isMoved || move.state === "leaving") {
      return;
    }
    if (!isHere && move.state === "waiting") {
      move.takenAway(at);
      await this.moves.save(move);
      return;
    }
    if (isHere && isConcerned) {
      return;
    }
    if (move.isSettled) {
      await this.moves.delete(move);
    } else if (move.state !== "staying" || move.reason !== null) {
      move.cameBack(at);
      await this.moves.save(move);
    }
  }

  private async isArchived(
    known: readonly StorageMoveAggregate[],
    itemId: string,
  ): Promise<boolean> {
    const taskId = known.find((move) => move.itemId === itemId)?.taskId ?? null;
    return taskId === null || this.tasks.isArchived(taskId);
  }

  private async bringBackIfNeeded(
    id: string,
    {
      kind,
      takesAgentFiles,
      isBack,
    }: { kind: MovableItems; takesAgentFiles: boolean; isBack: boolean },
  ): Promise<void> {
    const move = await this.moves.getById(id);
    if (move === null || !move.isMoved || this.isClosed) {
      return;
    }
    const isForAgentFiles =
      takesAgentFiles &&
      kind.agentFiles !== null &&
      (await this.rule.isAsked(move)) &&
      (await kind.agentFiles.canLetGo(move, await this.files.of(id)));
    if (
      isBack ||
      isForAgentFiles ||
      !(await this.tasks.isArchived(move.taskId))
    ) {
      await this.items.bringBack(move);
    }
  }
}
