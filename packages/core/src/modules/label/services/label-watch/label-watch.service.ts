import { Injectable } from "@nestjs/common";
import { VersionedStream } from "@repo/core/libs/async/versioned-stream";

export interface WatchLabelsOptions {
  signal?: AbortSignal | undefined;
}

@Injectable()
export class LabelWatchService {
  private readonly stream = new VersionedStream<number>({ same: Object.is });
  private revision = 0;

  public constructor() {
    this.stream.publish(this.revision);
  }

  public changed(): void {
    this.revision += 1;
    this.stream.publish(this.revision);
  }

  public async *watch({
    signal,
  }: WatchLabelsOptions): AsyncGenerator<{ revision: number }> {
    for await (const { value } of this.stream.changes({ after: -1, signal })) {
      yield { revision: value };
    }
  }
}
