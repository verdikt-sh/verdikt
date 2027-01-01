import { Injectable, type OnModuleInit } from "@nestjs/common";
import { DeviceStorageService } from "@repo/core/modules/device-storage/device-storage.service";
import { SessionService } from "@repo/core/modules/session/session.service";
import { MovedItemsService } from "@repo/core/modules/storage-move/services/moved-items/moved-items.service";
import { MovedMarksService } from "@repo/core/modules/storage-move/services/moved-marks/moved-marks.service";
import {
  type Brought,
  type BroughtBack,
  broughtOf,
} from "@repo/core/modules/storage-move/services/storage-move-step/movable-kind.types";
import { StorageMovingService } from "@repo/core/modules/storage-move/services/storage-moving/storage-moving.service";
import { SyncService } from "@repo/core/modules/sync/sync.service";

const WORST_FIRST = [
  "unreachable",
  "outdated",
  "open",
  "damaged",
  "gone",
  "partly",
] as const satisfies readonly BroughtBack[];

type ConversationBack = "gone" | "here" | "outdated" | "unreachable";

const WAITS: ReadonlySet<BroughtBack> = new Set([
  "damaged",
  "open",
  "outdated",
  "unreachable",
]);

@Injectable()
export class StorageMoveService implements OnModuleInit {
  public constructor(
    private readonly items: MovedItemsService,
    private readonly moving: StorageMovingService,
    private readonly marks: MovedMarksService,
    private readonly sync: SyncService,
    private readonly storage: DeviceStorageService,
    private readonly sessions: SessionService,
  ) {}

  public onModuleInit(): void {
    this.sessions.kept.bringMovedBackWith({
      bringBack: (sessionId) => this.bringConversationBack(sessionId),
      among: (sessionIds) => this.items.movedSessions(sessionIds),
    });
    this.sync.onlyThere.countWith({
      count: async (ask) => {
        const [there, cut] = await Promise.all([
          this.items.onlyThere(ask),
          this.items.leavingOfOrganisation(ask.orgId),
        ]);
        return there.length + cut.length;
      },
      bringBack: (taskId) => this.bringTaskBack(taskId),
      leaveBehind: (taskId) => this.leaveTaskBehind(taskId),
      whileNothingLeaves: (orgId, work) =>
        this.moving.whileNothingLeaves(orgId, work),
    });
  }

  private async bringTaskBack(taskId: string): Promise<"done" | "waits"> {
    const moves = await this.items.leavingOfTask(taskId);
    const brought =
      moves.length === 0 ? "back" : (await this.broughtAll(moves)).brought;
    if (WAITS.has(brought)) {
      return "waits";
    }
    await this.marks.cameBack(taskId);
    return "done";
  }

  private async leaveTaskBehind(taskId: string): Promise<void> {
    const moves = await this.items.leavingOfTask(taskId);
    if (moves.length > 0) {
      await this.items.leaveBehind(moves);
      void this.moving.run();
    }
  }

  private async bringConversationBack(
    sessionId: string,
  ): Promise<ConversationBack> {
    const { brought } = await this.bringSessionBack(sessionId);
    if (brought === "outdated") {
      return brought;
    }
    if (WAITS.has(brought)) {
      return "unreachable";
    }
    return brought === "gone" ? "gone" : "here";
  }

  public run(): Promise<void> {
    return this.moving.run();
  }

  public async isMoved(sessionId: string): Promise<boolean> {
    return (await this.items.movedSession(sessionId)) !== null;
  }

  public async bringSessionBack(sessionId: string): Promise<Brought> {
    const move = await this.items.movedSession(sessionId);
    return move === null ? broughtOf("back") : this.broughtAll([move]);
  }

  public async bringDocumentsBack(taskId: string): Promise<Brought> {
    const moves = await this.items.leavingOfTask(taskId);
    return this.broughtAll(
      moves.filter(({ kind }) => kind === "archived-documents"),
    );
  }

  private async broughtAll(
    moves: Parameters<MovedItemsService["bringBackAll"]>[0],
  ): Promise<Brought> {
    const items = await this.items.bringBackAll(moves);
    const brought = new Set(items.map((one) => one.brought));
    const back = items.filter(
      (one) => one.brought === "back" || one.brought === "partly",
    );
    if (back.length > 0) {
      for (const kind of new Set(back.map(({ move }) => move.kind))) {
        this.storage.remeasure(kind);
      }
      this.storage.changed("moves");
      void this.moving.run();
    }
    return {
      brought: WORST_FIRST.find((one) => brought.has(one)) ?? "back",
      lost: items.flatMap(({ lost }) => lost),
    };
  }
}
