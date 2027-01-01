import { Inject, Injectable } from "@nestjs/common";
import { inBatches } from "@repo/core/libs/async/in-batches";
import { KeyedQueue } from "@repo/core/libs/async/keyed-queue";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import type { OnlyThereAsk } from "@repo/core/modules/device-storage/device-storage.service";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import { ServerService } from "@repo/core/modules/server/server.service";
import {
  STORAGE_MOVE_REPOSITORY,
  type StorageMoveRepositoryPort,
} from "@repo/core/modules/storage-move/database/storage-move/storage-move.repository.port";
import type { StorageMoveAggregate } from "@repo/core/modules/storage-move/domain/storage-move/storage-move.aggregate";
import type { MovedKind } from "@repo/core/modules/storage-move/domain/storage-move/storage-move.types";
import { ConversationMoveService } from "@repo/core/modules/storage-move/services/conversation-move/conversation-move.service";
import { DocumentMoveService } from "@repo/core/modules/storage-move/services/document-move/document-move.service";
import { ProvenFilesService } from "@repo/core/modules/storage-move/services/proven-files/proven-files.service";
import {
  type Brought,
  broughtOf,
  type MovableItems,
} from "@repo/core/modules/storage-move/services/storage-move-step/movable-kind.types";

export interface BroughtItem extends Brought {
  move: StorageMoveAggregate;
}

const LOOKS_AT_ONCE = 16;

@Injectable()
export class MovedItemsService {
  private readonly logger: LoggerPort;
  private readonly turns = new KeyedQueue();
  private readonly kinds: readonly MovableItems[];

  public constructor(
    @Inject(STORAGE_MOVE_REPOSITORY)
    private readonly moves: StorageMoveRepositoryPort,
    private readonly files: ProvenFilesService,
    conversations: ConversationMoveService,
    documents: DocumentMoveService,
    private readonly server: ServerService,
    private readonly clock: ClockService,
    logging: LoggingService,
  ) {
    this.logger = logging.child({ context: "storage-move" });
    this.kinds = [conversations, documents];
  }

  public all(): readonly MovableItems[] {
    return this.kinds;
  }

  public of(name: MovedKind): MovableItems {
    const found = this.kinds.find(({ kind }) => kind === name);
    if (found === undefined) {
      throw new Error(`nothing moves the items of ${name}`);
    }
    return found;
  }

  public inTurn<Result>(
    { kind, itemId }: { kind: MovedKind; itemId: string },
    work: () => Promise<Result>,
  ): Promise<Result> {
    return this.turns.run(`${kind}/${itemId}`, work);
  }

  public bringBack(move: StorageMoveAggregate): Promise<BroughtItem> {
    return this.inTurn(move, async () => {
      const known = await this.moves.getById(move.id);
      if (known === null || !known.isMoved) {
        return { move, ...broughtOf("back") };
      }
      const { brought, lost } = await this.of(known.kind).bringBack(
        known,
        await this.files.of(known.id),
      );
      if (brought === "partly") {
        this.logger.warn("a part of what had moved is lost on its server", {
          kind: known.kind,
          itemId: known.itemId,
          lost,
        });
      }
      if (brought === "back" || brought === "partly") {
        known.cameBack(this.clock.now());
        await this.moves.save(known);
      }
      return { move: known, brought, lost };
    });
  }

  public async leaveBehind(
    moves: readonly StorageMoveAggregate[],
  ): Promise<void> {
    for (const move of moves) {
      await this.inTurn(move, async () => {
        const known = await this.moves.getById(move.id);
        if (known?.isMoved === true) {
          known.cameBack(this.clock.now());
          await this.moves.save(known);
        }
      });
    }
  }

  public async bringBackAll(
    moves: readonly StorageMoveAggregate[],
  ): Promise<BroughtItem[]> {
    const brought: BroughtItem[] = [];
    for (const move of moves) {
      brought.push(await this.bringBack(move));
    }
    return brought;
  }

  public async movedSession(
    sessionId: string,
  ): Promise<StorageMoveAggregate | null> {
    const move = await this.moves.getByItem({
      kind: "conversations",
      itemId: sessionId,
    });
    return move?.isMoved === true ? move : null;
  }

  public async movedSessions(
    sessionIds: readonly string[],
  ): Promise<ReadonlySet<string>> {
    const asked = new Set(sessionIds);
    const moves = await this.moves.findAll();
    return new Set(
      moves.flatMap(({ kind, itemId, isMovedAndHeld }) =>
        kind === "conversations" && isMovedAndHeld && asked.has(itemId)
          ? [itemId]
          : [],
      ),
    );
  }

  public async leavingOfTask(taskId: string): Promise<StorageMoveAggregate[]> {
    const moves = await this.moves.findAll();
    return moves.filter(
      (move) => move.state !== "staying" && move.taskId === taskId,
    );
  }

  public async leavingOfOrganisation(
    orgId: string,
  ): Promise<StorageMoveAggregate[]> {
    const moves = await this.moves.findAll();
    return moves.filter(
      (move) => move.state === "leaving" && move.orgId === orgId,
    );
  }

  public async onlyThere({
    orgId,
    taskId,
  }: OnlyThereAsk): Promise<StorageMoveAggregate[]> {
    const moves =
      orgId === null
        ? await this.ofSignedOut()
        : await this.ofOrganisation(orgId);
    return this.notHere(
      moves.filter(
        (move) =>
          move.isMovedAndHeld && (taskId === null || move.taskId === taskId),
      ),
    );
  }

  public async ofOrganisation(orgId: string): Promise<StorageMoveAggregate[]> {
    const moves = await this.moves.findAll();
    return moves.filter((move) => move.orgId === orgId);
  }

  public async signedOutOf(
    rows: readonly StorageMoveAggregate[],
  ): Promise<ReadonlySet<string>> {
    if (rows.length === 0 || (await this.server.hasUnreadableSession())) {
      return new Set();
    }
    const connected = new Set(
      (await this.server.connections()).map(({ orgId }) => orgId),
    );
    return new Set(
      rows.flatMap(({ orgId }) => (connected.has(orgId) ? [] : [orgId])),
    );
  }

  private async ofSignedOut(): Promise<StorageMoveAggregate[]> {
    const moves = await this.moves.findAll();
    const signedOut = await this.signedOutOf(moves);
    return moves.filter(({ orgId }) => signedOut.has(orgId));
  }

  public async isStillHere(move: StorageMoveAggregate): Promise<boolean> {
    const { agentFiles } = this.of(move.kind);
    return (
      agentFiles !== null &&
      move.isMoved &&
      (await agentFiles.holdAll(move, await this.files.of(move.id)))
    );
  }

  public async notHere(
    moves: readonly StorageMoveAggregate[],
  ): Promise<StorageMoveAggregate[]> {
    const found = await inBatches(moves, {
      size: LOOKS_AT_ONCE,
      map: async (move) => ((await this.isStillHere(move)) ? [] : [move]),
    });
    return found.flat();
  }
}
