import { Injectable } from "@nestjs/common";
import { DeviceStorageService } from "@repo/core/modules/device-storage/device-storage.service";
import type { LoggerPort } from "@repo/core/modules/logging/adapters/logger/logger.port";
import { LoggingService } from "@repo/core/modules/logging/logging.service";

type KindSent = "conversations" | "side";

const NAMES: Record<KindSent, string> = {
  conversations: "conversations",
  side: "files beside conversations",
};

@Injectable()
export class ServerRoomService {
  private readonly logger: LoggerPort;
  private readonly full = new Map<string, Set<KindSent>>();

  public constructor(
    private readonly storage: DeviceStorageService,
    logging: LoggingService,
  ) {
    this.logger = logging.child({ context: "conversation-upload" });
  }

  public async takes(orgId: string, kind: KindSent): Promise<boolean> {
    return (
      this.full.get(orgId)?.has(kind) !== true &&
      (await this.storage.takes(orgId, kind))
    );
  }

  public ranOut(orgId: string, kind: KindSent): void {
    this.full.set(orgId, new Set(this.full.get(orgId)).add(kind));
    this.logger.warn(
      `the server keeps no more ${NAMES[kind]} until it is checked again`,
      { orgId },
    );
  }

  public checked(orgId: string): void {
    this.full.delete(orgId);
  }
}
