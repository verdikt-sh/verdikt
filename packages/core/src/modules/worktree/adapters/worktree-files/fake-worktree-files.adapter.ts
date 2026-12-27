import { comparePaths } from "@repo/core/libs/paths/path-order";
import type {
  WorktreeFileListing,
  WorktreeFilesInput,
  WorktreeFilesPort,
} from "@repo/core/modules/worktree/adapters/worktree-files/worktree-files.port";

export class FakeWorktreeFilesAdapter implements WorktreeFilesPort {
  public readonly calls: WorktreeFilesInput[] = [];
  private readonly answers = new Map<string, WorktreeFileListing | null>();
  private readonly planted = new Map<string, string[]>();
  private held: Promise<void> | null = null;

  public answer(id: string, listing: WorktreeFileListing | null): void {
    this.answers.set(id, listing);
  }

  public plant(worktree: string, files: readonly string[]): void {
    this.planted.set(worktree, [...files]);
  }

  public hold(): () => void {
    const gate = Promise.withResolvers<void>();
    this.held = gate.promise;
    return () => {
      if (this.held === gate.promise) {
        this.held = null;
      }
      gate.resolve();
    };
  }

  public async list(
    input: WorktreeFilesInput,
  ): Promise<WorktreeFileListing | null> {
    this.calls.push(input);
    await this.held;
    if (this.answers.has(input.id)) {
      const answer = this.answers.get(input.id) ?? null;
      return answer === null
        ? null
        : { files: [...answer.files], truncated: answer.truncated };
    }
    const planted = this.planted.get(input.worktree) ?? null;
    if (planted === null) {
      return null;
    }
    const files = [...new Set(planted)].toSorted(comparePaths);
    return {
      files: files.slice(0, input.maxFiles),
      truncated: files.length > input.maxFiles,
    };
  }
}
