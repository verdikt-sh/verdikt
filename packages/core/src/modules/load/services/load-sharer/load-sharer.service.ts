import { Injectable } from "@nestjs/common";
import { PreferenceService } from "@repo/core/modules/preference/preference.service";
import { ServerService } from "@repo/core/modules/server/server.service";

export interface LoadSharer {
  organisationId: string;
  memberId: string;
  since: Date;
}

@Injectable()
export class LoadSharerService {
  public constructor(
    private readonly preferences: PreferenceService,
    private readonly server: ServerService,
  ) {}

  public async sharer(): Promise<LoadSharer | null> {
    const sharing = await this.preferences.get("loadSharing");
    if (sharing === null) {
      return null;
    }
    const membership = await this.server.membership(sharing.organisationId);
    return membership !== null && membership.memberId === sharing.memberId
      ? { ...membership, since: new Date(sharing.since) }
      : null;
  }
}
