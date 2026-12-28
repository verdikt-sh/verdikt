import { Injectable } from "@nestjs/common";
import type { SyncOutboxEntry } from "@repo/core/libs/sync/sync-outbox";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";
import type { z } from "zod";

@Injectable()
export class UnsentArgsService {
  private readonly logger: LoggerPort;

  public constructor(logging: LoggingService) {
    this.logger = logging.child({ context: "sync" });
  }

  public read<Args>(
    schema: z.ZodType<Args>,
    { args }: SyncOutboxEntry,
  ): Args | null {
    const read = schema.safeParse(args);
    if (read.success) {
      return read.data;
    }
    this.logger.warn("an unsent write does not say what it is", {
      id: args.id,
      err: read.error,
    });
    return null;
  }
}
