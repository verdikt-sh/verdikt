import { Injectable } from "@nestjs/common";
import { KeyedQueue } from "@repo/core/libs/async/keyed-queue";

@Injectable()
export class FlowRunQueueService {
  private readonly runs = new KeyedQueue();
  private readonly starts = new KeyedQueue();

  public queued<T>(runId: string, work: () => Promise<T>): Promise<T> {
    return this.runs.run(runId, work);
  }

  public startsIn<T>(taskId: string, work: () => Promise<T>): Promise<T> {
    return this.starts.run(taskId, work);
  }
}
