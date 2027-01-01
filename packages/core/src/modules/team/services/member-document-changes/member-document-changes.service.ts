import { Injectable, type OnModuleDestroy } from "@nestjs/common";
import { BoardService } from "@repo/core/modules/team/services/board/board.service";

const SHOWN_EVERY_MS = 300;

@Injectable()
export class MemberDocumentChangesService implements OnModuleDestroy {
  readonly #moved = new Set<string>();
  #timer: ReturnType<typeof setTimeout> | null = null;

  public constructor(private readonly board: BoardService) {}

  public moved(taskId: string): void {
    this.#moved.add(taskId);
    this.#timer ??= setTimeout(() => {
      this.flush();
    }, SHOWN_EVERY_MS).unref();
  }

  public flush(): void {
    this.clearTimer();
    const taskIds = [...this.#moved];
    this.#moved.clear();
    this.board.copiesMoved(taskIds);
  }

  public onModuleDestroy(): void {
    this.clearTimer();
  }

  private clearTimer(): void {
    if (this.#timer !== null) {
      clearTimeout(this.#timer);
      this.#timer = null;
    }
  }
}
