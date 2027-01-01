import { Injectable } from "@nestjs/common";
import { OnlyOnServerException } from "@repo/core/modules/sync/domain/sync-organisation/only-on-server.exceptions";

export interface OnlyOnServerAsk {
  orgId: string;
  taskId: string | null;
}

export interface OnlyOnServerSource {
  count(ask: OnlyOnServerAsk): Promise<number>;
  bringBack(taskId: string): Promise<"done" | "waits">;
  leaveBehind(taskId: string): Promise<void>;
  whileNothingLeaves<Result>(
    orgId: string,
    work: () => Promise<Result>,
  ): Promise<Result>;
}

@Injectable()
export class SyncOnlyOnServerService {
  private source: OnlyOnServerSource | null = null;

  public countWith(source: OnlyOnServerSource): void {
    if (this.source !== null) {
      throw new Error("what is only on a server is already counted");
    }
    this.source = source;
  }

  public whileNothingLeaves<Result>(
    orgId: string,
    work: () => Promise<Result>,
  ): Promise<Result> {
    return this.source === null
      ? work()
      : this.source.whileNothingLeaves(orgId, work);
  }

  public async leaveBehind(taskId: string): Promise<void> {
    await this.source?.leaveBehind(taskId);
  }

  public async bringBack(task: {
    orgId: string;
    taskId: string;
  }): Promise<void> {
    if ((await this.source?.bringBack(task.taskId)) === "waits") {
      await this.assertNothing(task);
      throw new OnlyOnServerException(
        "a part of this task is only on the organization's server, and cannot come back yet",
        { metadata: { count: 1 } },
      );
    }
  }

  public async assertNothing(ask: OnlyOnServerAsk): Promise<void> {
    const count = (await this.source?.count(ask)) ?? 0;
    if (count > 0) {
      throw new OnlyOnServerException(
        `${String(count)} ${count === 1 ? "item is" : "items are"} only on the organization's server. Bring them back to this device first, or say to leave them there.`,
        { metadata: { count } },
      );
    }
  }
}
