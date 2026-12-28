import { Injectable } from "@nestjs/common";
import { EventBus } from "@nestjs/cqrs";
import { VersionedStream } from "@repo/core/libs/async/versioned-stream";
import { CostsSavedEvent } from "@repo/core/modules/cost/domain/cost-exchange/costs-saved.event";

export interface WatchCostsOptions {
  signal?: AbortSignal | undefined;
}

@Injectable()
export class CostWatchService {
  private readonly stream = new VersionedStream<number>({ same: Object.is });
  private revision = 0;

  public constructor(private readonly events: EventBus) {
    this.stream.publish(this.revision);
  }

  public counted(): void {
    this.changed();
    this.events.publish(new CostsSavedEvent());
  }

  public changed(): void {
    this.revision += 1;
    this.stream.publish(this.revision);
  }

  public async *watch({
    signal,
  }: WatchCostsOptions): AsyncGenerator<{ revision: number }> {
    for await (const { value } of this.stream.changes({ after: -1, signal })) {
      yield { revision: value };
    }
  }
}
