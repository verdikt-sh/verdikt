import { Injectable } from "@nestjs/common";
import { StorageMoveService } from "@repo/core/modules/storage-move/storage-move.service";
import { WorktreeService } from "@repo/core/modules/worktree/worktree.service";

const BACK: ReadonlySet<string> = new Set(["back", "partly", "gone"]);

@Injectable()
export class MovedDocumentsService {
  private readonly lost = new Map<string, readonly string[]>();
  private readonly told = new Map<string, string[]>();

  public constructor(
    private readonly moves: StorageMoveService,
    private readonly worktrees: WorktreeService,
  ) {}

  public async bringBack(taskId: string): Promise<boolean> {
    const { brought, lost } = await this.moves.bringDocumentsBack(taskId);
    const known = this.lost.get(taskId) ?? [];
    this.lost.set(taskId, [...new Set([...known, ...lost])]);
    return BACK.has(brought);
  }

  public async settle(taskId: string): Promise<void> {
    const paths = [...(this.lost.get(taskId) ?? [])];
    this.lost.delete(taskId);
    if (paths.length === 0) {
      return;
    }
    const found = await this.worktrees.probeFiles(taskId, {
      paths,
      sniffBytes: 0,
    });
    this.told.set(
      taskId,
      paths.filter((_path, index) => (found[index] ?? null) === null),
    );
  }

  public takeLost(taskId: string): string[] {
    const lost = this.told.get(taskId) ?? [];
    this.told.delete(taskId);
    return lost;
  }
}
