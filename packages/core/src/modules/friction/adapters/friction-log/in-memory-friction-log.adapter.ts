import {
  lineOf,
  pageOf,
  readSizeOf,
} from "@repo/core/modules/friction/adapters/friction-log/friction-line.mapper";
import type {
  FrictionLogPage,
  FrictionLogPort,
} from "@repo/core/modules/friction/adapters/friction-log/friction-log.port";
import type { Friction } from "@repo/core/modules/friction/domain/friction/friction.types";

export class InMemoryFrictionLogAdapter implements FrictionLogPort {
  private content = Buffer.alloc(0);

  public append(friction: Friction): Promise<void> {
    this.appendRaw(lineOf(friction));
    return Promise.resolve();
  }

  public appendRaw(text: string): void {
    this.content = Buffer.concat([this.content, Buffer.from(text, "utf8")]);
  }

  public readFrom(offset: number, limit: number): Promise<FrictionLogPage> {
    const bytes = this.content.subarray(offset, offset + readSizeOf(limit));
    return Promise.resolve(pageOf({ bytes, offset, limit }));
  }

  public frictions(): Friction[] {
    const { entries } = pageOf({
      bytes: this.content,
      offset: 0,
      limit: Number.MAX_SAFE_INTEGER,
    });
    return entries.flatMap(({ friction }) =>
      friction === null ? [] : [friction],
    );
  }
}
