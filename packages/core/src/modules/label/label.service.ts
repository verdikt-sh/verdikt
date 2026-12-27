import { Injectable } from "@nestjs/common";
import {
  LabelEditService,
  type MemberTasksForgotten,
} from "@repo/core/modules/label/services/label-edit/label-edit.service";
import {
  LabelWatchService,
  type WatchLabelsOptions,
} from "@repo/core/modules/label/services/label-watch/label-watch.service";

@Injectable()
export class LabelService {
  public constructor(
    private readonly edits: LabelEditService,
    private readonly changes: LabelWatchService,
  ) {}

  public leaveOrganisation(orgId: string): Promise<void> {
    return this.edits.leaveOrganisation(orgId);
  }

  public forgetMemberTasks(input: MemberTasksForgotten): Promise<void> {
    return this.edits.forgetMemberTasks(input);
  }

  public watchChanges(
    options: WatchLabelsOptions,
  ): AsyncGenerator<{ revision: number }> {
    return this.changes.watch(options);
  }
}
