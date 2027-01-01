import { Inject, Injectable, type OnModuleInit } from "@nestjs/common";
import {
  type BroughtBackItems,
  type DeviceStorageChoices,
  DeviceStorageService,
  type ItemRef,
  type MovePlace,
  type MoveStatus,
  type NotBackReason,
  type NotBroughtBack,
  type OnlyThereAsk,
  type StayingShare,
  type StorageScope,
} from "@repo/core/modules/device-storage/device-storage.service";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import { ServerService } from "@repo/core/modules/server/server.service";
import {
  STORAGE_MOVE_REPOSITORY,
  type StorageMoveRepositoryPort,
} from "@repo/core/modules/storage-move/database/storage-move/storage-move.repository.port";
import { MoveChecksDomainService } from "@repo/core/modules/storage-move/domain/services/move-checks/move-checks.domain-service";
import {
  MOVE_DELAY_MS,
  type MovableItem,
  type StorageMoveAggregate,
} from "@repo/core/modules/storage-move/domain/storage-move/storage-move.aggregate";
import type { MoveReason } from "@repo/core/modules/storage-move/domain/storage-move/storage-move.types";
import { MoveRuleService } from "@repo/core/modules/storage-move/services/move-rule/move-rule.service";
import {
  type BroughtItem,
  MovedItemsService,
} from "@repo/core/modules/storage-move/services/moved-items/moved-items.service";
import type {
  ItemFacts,
  MovableItems,
} from "@repo/core/modules/storage-move/services/storage-move-step/movable-kind.types";
import { StorageMovingService } from "@repo/core/modules/storage-move/services/storage-moving/storage-moving.service";
import { TaskService } from "@repo/core/modules/task/task.service";

interface PreviewAsk {
  scope: StorageScope;
  choices: DeviceStorageChoices;
}

function statusOf(
  row: StorageMoveAggregate,
  titles: ReadonlyMap<string, string>,
): MoveStatus {
  const { kind, itemId: id, orgId, taskId, name, bytes, reason } = row;
  const isWaiting =
    (row.state === "waiting" || row.state === "leaving") &&
    reason !== "cannot-set-aside";
  return {
    kind,
    id,
    name,
    bytes,
    taskId,
    taskTitle: titles.get(taskId) ?? null,
    organisationId: orgId,
    state: row.isMoved ? "moved" : isWaiting ? "waits" : "stays",
    reason,
    leavesAt: isWaiting ? (row.leavesAt?.getTime() ?? null) : null,
  };
}

@Injectable()
export class MoveSourceService implements OnModuleInit {
  private readonly logger: LoggerPort;

  public constructor(
    @Inject(STORAGE_MOVE_REPOSITORY)
    private readonly moves: StorageMoveRepositoryPort,
    private readonly items: MovedItemsService,
    private readonly rule: MoveRuleService,
    private readonly checks: MoveChecksDomainService,
    private readonly moving: StorageMovingService,
    private readonly server: ServerService,
    private readonly tasks: TaskService,
    private readonly storage: DeviceStorageService,
    logging: LoggingService,
  ) {
    this.logger = logging.child({ context: "storage-move" });
  }

  public onModuleInit(): void {
    this.storage.onlyThereWith((ask) => this.onlyThere(ask));
    for (const items of this.items.all()) {
      this.storage.moveWith({
        kind: items.kind,
        statuses: () => this.statuses(items),
        places: () => this.places(items),
        preview: (ask) => this.preview(items, ask),
        bringBack: (refs) => this.bringBack(items, refs),
      });
    }
  }

  private async rowsOf({
    kind,
  }: MovableItems): Promise<StorageMoveAggregate[]> {
    const moves = await this.moves.findAll();
    return moves.filter((move) => move.kind === kind);
  }

  private async statuses(items: MovableItems): Promise<MoveStatus[]> {
    const rows = await this.rowsOf(items);
    const known = new Set(rows.map(({ itemId }) => itemId));
    const choices = await this.storage.choices();
    const personal =
      choices === null
        ? []
        : (await items.archived()).filter(
            (one) =>
              one.isPersonal &&
              !known.has(one.item.itemId) &&
              this.rule.concerns(choices, one),
          );
    const shown = rows.filter(
      ({ state, reason }) => state !== "staying" || reason !== null,
    );
    const titles = await this.tasks.titlesOf([
      ...new Set([
        ...shown.map(({ taskId }) => taskId),
        ...personal.map(({ item }) => item.taskId),
      ]),
    ]);
    return [
      ...shown.map((row) => statusOf(row, titles)),
      ...personal.map(({ item }): MoveStatus => ({
        kind: items.kind,
        id: item.itemId,
        name: item.name,
        bytes: item.bytes,
        taskId: item.taskId,
        taskTitle: titles.get(item.taskId) ?? null,
        organisationId: null,
        state: "stays",
        reason: "personal",
        leavesAt: null,
      })),
    ];
  }

  private async onlyThere(ask: OnlyThereAsk): Promise<MoveStatus[]> {
    const there = await this.items.onlyThere(ask);
    const titles = await this.tasks.titlesOf([
      ...new Set(there.map(({ taskId }) => taskId)),
    ]);
    return there.map((row) => statusOf(row, titles));
  }

  private async places(items: MovableItems): Promise<MovePlace[]> {
    const rows = await this.items.notHere(await this.rowsOf(items));
    const signedOutOf = await this.items.signedOutOf(rows);
    const placed = rows.flatMap((row): MovePlace[] => {
      const { itemId: id, taskId, name, bytes, leavesAt } = row;
      const comesBack =
        row.isLost || signedOutOf.has(row.orgId) ? "no" : "server";
      if (row.isMoved) {
        return [
          {
            id,
            taskId,
            name,
            bytes,
            where: "server",
            comesBack,
            leavesAt: null,
          },
        ];
      }
      return row.state === "waiting"
        ? [
            {
              id,
              taskId,
              name,
              bytes,
              where: "both",
              comesBack,
              leavesAt: leavesAt?.getTime() ?? null,
            },
          ]
        : [];
    });
    if (items.sending === null) {
      return placed;
    }
    const known = new Set(placed.map(({ id }) => id));
    const sent = [...(await items.sending.sentWhole())]
      .filter((id) => !known.has(id))
      .map((id): MovePlace => ({
        id,
        taskId: null,
        name: null,
        bytes: 0,
        where: "both",
        comesBack: "no",
        leavesAt: null,
      }));
    return [...placed, ...sent];
  }

  private async preview(
    items: MovableItems,
    { scope, choices }: PreviewAsk,
  ): Promise<{
    moves: string[];
    stays: StayingShare[];
    hidesSecrets: boolean;
  }> {
    const rows = await this.rowsOf(items);
    const reasons = new Map(
      rows.flatMap(({ itemId, reason }) =>
        reason !== null && this.checks.isOnlyKnownByProof(reason)
          ? [[itemId, reason]]
          : [],
      ),
    );
    const asked = (await items.archived())
      .filter(
        (one) =>
          this.rule.decidingScope(choices, one) === scope &&
          this.rule.concerns(choices, one),
      )
      .map(({ item }) => item);
    const offering = await this.offering(items, asked);
    const moves: string[] = [];
    const staying: { reason: MoveReason; bytes: number }[] = [];
    for (const { item, facts } of await items.factsOfAll(asked)) {
      const { itemId, orgId, bytes } = item;
      const isOffered = offering.has(orgId);
      const known = reasons.get(itemId) ?? null;
      const reason =
        this.standing(facts, isOffered) ??
        (isOffered && known === "rest-not-sent" ? null : known);
      if (reason === null) {
        moves.push(itemId);
      } else {
        staying.push({ reason, bytes });
      }
    }
    return {
      moves,
      hidesSecrets: await this.hidesSecrets(items, { moves, rows }),
      stays: [...Map.groupBy(staying, ({ reason }) => reason)].map(
        ([reason, held]) => ({
          reason,
          count: held.length,
          bytes: held.reduce((sum, { bytes }) => sum + bytes, 0),
        }),
      ),
    };
  }

  private async offering(
    { sending }: MovableItems,
    asked: readonly MovableItem[],
  ): Promise<ReadonlySet<string>> {
    const offering = new Set<string>();
    for (const orgId of new Set(asked.map((item) => item.orgId))) {
      if ((await sending?.offers(orgId)) === true) {
        offering.add(orgId);
      }
    }
    return offering;
  }

  private async hidesSecrets(
    { sending }: MovableItems,
    {
      moves,
      rows,
    }: { moves: readonly string[]; rows: readonly StorageMoveAggregate[] },
  ): Promise<boolean> {
    if (sending === null) {
      return false;
    }
    const isMasked = new Map(
      rows.flatMap(({ itemId, proof }) =>
        proof === null ? [] : [[itemId, proof.isMasked]],
      ),
    );
    return (
      moves.some((id) => isMasked.get(id) === true) ||
      (await sending.mayHideSecrets(moves.filter((id) => !isMasked.has(id))))
    );
  }

  private standing(facts: ItemFacts, isOffered: boolean): MoveReason | null {
    return this.checks.standing({
      ...facts,
      sendsRest: facts.sendsRest || isOffered,
      leavesAt: facts.now.getTime() + MOVE_DELAY_MS,
    });
  }

  private async bringBack(
    items: MovableItems,
    refs: readonly ItemRef[],
  ): Promise<BroughtBackItems> {
    const asked = new Set(refs.map(({ id }) => id));
    const rows = (await this.rowsOf(items)).filter(
      (row) => row.isMoved && asked.has(row.itemId),
    );
    const brought: BroughtItem[] = [];
    const away = new Map<string, NotBackReason>();
    for (const row of rows) {
      const one = await this.tried(row);
      if (one === null) {
        away.set(row.itemId, "failed");
      } else if (one.brought === "back" || one.brought === "partly") {
        brought.push(one);
      } else {
        const isSignedOut = (await this.server.connection(row.orgId)) === null;
        away.set(row.itemId, isSignedOut ? "signed-out" : one.brought);
      }
    }
    if (brought.length > 0) {
      this.storage.remeasure(items.kind);
      this.storage.changed("moves");
      void this.moving.run();
    }
    const here = await items.here(refs.map(({ id }) => id));
    const stayed = refs.flatMap((ref): NotBroughtBack[] => {
      const reason = away.get(ref.id) ?? (here.has(ref.id) ? null : "gone");
      return reason === null ? [] : [{ ref, reason }];
    });
    return {
      count: refs.length - stayed.length,
      bytes: brought.reduce((sum, { move }) => sum + move.bytes, 0),
      missing: brought.flatMap(({ lost }) => lost),
      stayed,
    };
  }

  private async tried(row: StorageMoveAggregate): Promise<BroughtItem | null> {
    try {
      return await this.items.bringBack(row);
    } catch (error) {
      this.logger.error("an item could not be brought back", {
        kind: row.kind,
        itemId: row.itemId,
        err: error,
      });
      return null;
    }
  }
}
