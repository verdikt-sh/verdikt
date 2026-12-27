import { Injectable } from "@nestjs/common";
import { ExceptionBase } from "@repo/core/libs/exceptions/exception.base";
import { EXCEPTION_CODES } from "@repo/core/libs/exceptions/exception.codes";
import { ScriptService } from "@repo/core/modules/script/script.service";
import { WorktreeService } from "@repo/core/modules/worktree/worktree.service";

export type AwaitedPlace = "ready" | "none" | "worktree-failed";

interface PlaceWait {
  taskId: string;
  signal: AbortSignal;
}

export function codeOf(error: unknown): string {
  return error instanceof ExceptionBase ? error.code : "";
}

@Injectable()
export class LaunchWaitService {
  public constructor(
    private readonly scripts: ScriptService,
    private readonly worktrees: WorktreeService,
  ) {}

  public async placeOf({ taskId, signal }: PlaceWait): Promise<AwaitedPlace> {
    const settled = await this.worktrees.settled(taskId, signal);
    if (settled === null) {
      return "none";
    }
    if (settled.kind === "failed") {
      return "worktree-failed";
    }
    const passed = new AbortController();
    try {
      const end = await this.scripts.launchEnded(taskId, {
        signal: AbortSignal.any([signal, passed.signal]),
        start: async () => {
          if (await this.launchPassed(taskId)) {
            passed.abort();
          }
        },
      });
      return end === "off" ? "none" : "ready";
    } catch (error) {
      if (passed.signal.aborted && !signal.aborted) {
        return "ready";
      }
      throw error;
    }
  }

  private async launchPassed(taskId: string): Promise<boolean> {
    try {
      await this.scripts.shellPlace({ taskId, laneId: null });
      return true;
    } catch (error) {
      if (codeOf(error) === EXCEPTION_CODES.SCRIPT_LAUNCH_NOT_PASSED) {
        return false;
      }
      throw error;
    }
  }
}
