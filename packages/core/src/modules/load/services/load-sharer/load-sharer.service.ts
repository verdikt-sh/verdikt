import { Injectable } from "@nestjs/common";
import {
  DeviceStorageService,
  type HeldSource,
} from "@repo/core/modules/device-storage/device-storage.service";
import { ServerService } from "@repo/core/modules/server/server.service";

export interface LoadSharer {
  organisationId: string;
  memberId: string;
  since: Date;
}

@Injectable()
export class LoadSharerService {
  public constructor(
    private readonly storage: DeviceStorageService,
    private readonly server: ServerService,
  ) {}

  public async sharers(): Promise<LoadSharer[]> {
    const connections = await this.server.connections();
    const sharers = await Promise.all(
      connections.map(({ orgId }) => this.sharerWith(orgId)),
    );
    return sharers.filter((sharer) => sharer !== null);
  }

  public async sharerWith(orgId: string): Promise<LoadSharer | null> {
    const since = await this.storage.sendingSince(orgId, "load");
    const membership = await this.server.membership(orgId);
    return since === null ||
      membership === null ||
      !(await this.storage.sends(orgId, "load"))
      ? null
      : { ...membership, since };
  }

  public holdWith(held: HeldSource["held"]): void {
    this.storage.holdWith({ kind: "load", held });
  }

  public namesUsage(orgId: string): Promise<boolean> {
    return this.storage.sends(orgId, "usage");
  }

  public takes(orgId: string): Promise<boolean> {
    return this.storage.takes(orgId, "load");
  }
}
