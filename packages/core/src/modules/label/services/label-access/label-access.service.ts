import { Injectable } from "@nestjs/common";
import { ClockService } from "@repo/core/modules/clock/clock.service";
import type { LabelledTask } from "@repo/core/modules/label/domain/label-set/label-set.types";
import { PreferenceService } from "@repo/core/modules/preference/preference.service";
import { ServerService } from "@repo/core/modules/server/server.service";

export interface LabelRights {
  orgId: string;
  me: string;
  attached: ReadonlySet<string>;
  edits: (task: LabelledTask) => boolean;
  renames: (orgId: string) => boolean;
}

@Injectable()
export class LabelAccessService {
  public constructor(
    private readonly preferences: PreferenceService,
    private readonly server: ServerService,
    private readonly clock: ClockService,
  ) {}

  public async rightsIn(orgId: string | null): Promise<LabelRights> {
    const attached = await this.attached();
    const shared = orgId !== null && attached.has(orgId) ? orgId : null;
    const { orgId: here, owner: me } = await this.preferences.writeIdentity(
      this.clock.now(),
      shared,
    );
    const everyTask = shared !== null && (await this.manages(shared));
    const everyName = orgId === null || everyTask;
    return {
      orgId: here,
      me,
      attached,
      edits: ({ owner, mine, takenBack }) =>
        !takenBack && (everyTask || (shared === null ? mine : owner === me)),
      renames: (named) => everyName && named === here,
    };
  }

  public attached(): Promise<ReadonlySet<string>> {
    return this.preferences.attachedOrganisations();
  }

  public memberNames(orgId: string): Promise<ReadonlyMap<string, string>> {
    return this.server.memberNames(orgId);
  }

  private async manages(orgId: string): Promise<boolean> {
    const role = (await this.server.connection(orgId))?.session.role ?? null;
    return role === "owner" || role === "admin";
  }
}
