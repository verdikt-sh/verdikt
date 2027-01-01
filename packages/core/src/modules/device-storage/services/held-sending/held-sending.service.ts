import { Injectable } from "@nestjs/common";
import type { SendKind } from "@repo/core/modules/device-storage/services/sending/sending.service";
import { LoggingService } from "@repo/core/modules/logging/logging.service";

export interface HeldAmount {
  count: number;
  bytes: number | null;
}

export interface HeldSource {
  kind: SendKind;
  held(orgId: string): Promise<HeldAmount>;
}

@Injectable()
export class HeldSendingService {
  private readonly sources = new Map<SendKind, HeldSource>();

  public constructor(private readonly logger: LoggingService) {}

  public holdWith(source: HeldSource): void {
    this.sources.set(source.kind, source);
  }

  public async of(orgId: string, kind: SendKind): Promise<HeldAmount | null> {
    const source = this.sources.get(kind) ?? null;
    if (source === null) {
      return null;
    }
    try {
      return await source.held(orgId);
    } catch (error) {
      this.logger.warn("what is held back could not be counted", {
        orgId,
        kind,
        err: error,
      });
      return null;
    }
  }
}
