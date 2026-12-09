import {
  FRICTION_LOG_MAX_BYTES,
  FrictionLineMapper,
} from "@repo/core/modules/friction/adapters/friction-log/friction-line.mapper";
import type {
  FrictionLogAppend,
  FrictionLogPage,
  FrictionLogPort,
} from "@repo/core/modules/friction/adapters/friction-log/friction-log.port";
import type { Friction } from "@repo/core/modules/friction/domain/friction/friction.types";

export interface InMemoryFrictionLogOptions {
  maxBytes?: number;
}

export class InMemoryFrictionLogAdapter implements FrictionLogPort {
  private readonly lines = new FrictionLineMapper();
  private readonly maxBytes: number;
  private content = Buffer.alloc(0);

  public constructor(options: InMemoryFrictionLogOptions = {}) {
    this.maxBytes = options.maxBytes ?? FRICTION_LOG_MAX_BYTES;
  }

  public append(friction: Friction): Promise<FrictionLogAppend> {
    const line = this.lines.lineOf(friction);
    if (this.content.length + Buffer.byteLength(line) > this.maxBytes) {
      return Promise.resolve("full");
    }
    this.appendRaw(line);
    return Promise.resolve("kept");
  }

  public appendRaw(text: string): void {
    this.content = Buffer.concat([this.content, Buffer.from(text, "utf8")]);
  }

  public readFrom(offset: number, limit: number): Promise<FrictionLogPage> {
    const bytes = this.content.subarray(
      offset,
      offset + this.lines.readSizeOf(limit),
    );
    return Promise.resolve(this.lines.pageOf({ bytes, offset, limit }));
  }

  public frictions(): Friction[] {
    const { entries } = this.lines.pageOf({
      bytes: this.content,
      offset: 0,
      limit: Number.MAX_SAFE_INTEGER,
    });
    return entries.flatMap(({ friction }) =>
      friction === null ? [] : [friction],
    );
  }
}
