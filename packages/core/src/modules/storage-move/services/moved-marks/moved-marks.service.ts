import { Inject, Injectable } from "@nestjs/common";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import { ServerService } from "@repo/core/modules/server/server.service";
import {
  STORAGE_MOVE_REPOSITORY,
  type StorageMoveRepositoryPort,
} from "@repo/core/modules/storage-move/database/storage-move/storage-move.repository.port";
import {
  DAY_MS,
  type StorageMoveAggregate,
} from "@repo/core/modules/storage-move/domain/storage-move/storage-move.aggregate";
import { MovedItemsService } from "@repo/core/modules/storage-move/services/moved-items/moved-items.service";
import { SyncService } from "@repo/core/modules/sync/sync.service";

const TOLD_AT_ONCE = 100;

const LOOK_EVERY_MS = DAY_MS;

@Injectable()
export class MovedMarksService {
  private readonly logger: LoggerPort;

  public constructor(
    @Inject(STORAGE_MOVE_REPOSITORY)
    private readonly moves: StorageMoveRepositoryPort,
    private readonly items: MovedItemsService,
    private readonly server: ServerService,
    private readonly sync: SyncService,
    private readonly clock: ClockService,
    logging: LoggingService,
  ) {
    this.logger = logging.child({ context: "storage-move" });
  }

  public async settle(): Promise<void> {
    const byOrg = Map.groupBy(await this.moves.findAll(), ({ orgId }) => orgId);
    for (const [orgId, moves] of byOrg) {
      if ((await this.server.connection(orgId))?.link !== "reachable") {
        continue;
      }
      try {
        await this.tell(orgId, moves);
        await this.look(orgId, moves);
      } catch (error) {
        this.logger.warn("what is only on a server could not be told to it", {
          orgId,
          err: error,
        });
      }
    }
  }

  public async cameBack(taskId: string): Promise<void> {
    const back = (await this.moves.findAll()).filter(
      (move) =>
        move.taskId === taskId &&
        move.toldCopyId !== null &&
        move.copyIdToTell === null,
    );
    for (const [orgId, moves] of Map.groupBy(back, (move) => move.orgId)) {
      if ((await this.server.connection(orgId))?.link !== "reachable") {
        continue;
      }
      try {
        await this.mark(orgId, { moves, isMoved: false });
      } catch (error) {
        this.logger.warn("what came back could not be told to its server", {
          orgId,
          taskId,
          err: error,
        });
      }
    }
  }

  private async tell(
    orgId: string,
    moves: readonly StorageMoveAggregate[],
  ): Promise<void> {
    const outdated = moves.filter(
      ({ toldCopyId, copyIdToTell }) =>
        toldCopyId !== null && toldCopyId !== copyIdToTell,
    );
    await this.mark(orgId, { moves: outdated, isMoved: false });
    await this.sync.deleteCopiesOfTasksAgain({
      orgId,
      taskIds: [...new Set(outdated.map(({ taskId }) => taskId))],
    });
    const untold = moves.filter(
      ({ toldCopyId, copyIdToTell }) =>
        copyIdToTell !== null && toldCopyId !== copyIdToTell,
    );
    await this.mark(orgId, { moves: untold, isMoved: true });
  }

  private async mark(
    orgId: string,
    {
      moves,
      isMoved,
    }: { moves: readonly StorageMoveAggregate[]; isMoved: boolean },
  ): Promise<void> {
    const copyIdOf = (move: StorageMoveAggregate) =>
      isMoved ? move.copyIdToTell : move.toldCopyId;
    for (let start = 0; start < moves.length; start += TOLD_AT_ONCE) {
      const batch = moves.slice(start, start + TOLD_AT_ONCE);
      const copyIds = batch.flatMap((move) => copyIdOf(move) ?? []);
      const marked = new Set(
        await this.server.offered.markMoved({ orgId, copyIds, isMoved }),
      );
      for (const move of batch) {
        const copyId = copyIdOf(move);
        if (!isMoved || (copyId !== null && marked.has(copyId))) {
          await this.changed(move, (known) => {
            known.told(isMoved ? copyId : null, this.clock.now());
          });
        }
      }
    }
  }

  private async look(
    orgId: string,
    moves: readonly StorageMoveAggregate[],
  ): Promise<void> {
    const at = this.clock.now();
    const due = moves.filter(
      ({ isMoved, lookedAt }) =>
        isMoved &&
        (lookedAt === null ||
          Math.abs(at.getTime() - lookedAt.getTime()) >= LOOK_EVERY_MS),
    );
    for (const [kind, ofKind] of Map.groupBy(due, (move) => move.kind)) {
      for (let start = 0; start < ofKind.length; start += TOLD_AT_ONCE) {
        const batch = ofKind.slice(start, start + TOLD_AT_ONCE);
        const held = await this.items.of(kind).heldByServer(orgId, batch);
        if (held === null) {
          break;
        }
        for (const move of batch) {
          await this.changed(move, (known) => {
            known.looked(!held.has(known.itemId), at);
          });
        }
      }
    }
  }

  private changed(
    move: StorageMoveAggregate,
    change: (known: StorageMoveAggregate) => void,
  ): Promise<void> {
    return this.items.inTurn(move, async () => {
      const known = await this.moves.getById(move.id);
      if (known !== null) {
        change(known);
        await this.moves.save(known);
      }
    });
  }
}
