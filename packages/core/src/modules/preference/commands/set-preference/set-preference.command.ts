import { Command } from "@nestjs/cqrs";
import type {
  Effort,
  Model,
  PermissionMode,
  ReportWriter,
  ShortcutChanges,
  Theme,
} from "@repo/core/modules/preference/domain/preference/preference.catalog";

interface SettableValues {
  theme: Theme;
  firstLaunch: "done";
  lastRepo: string;
  model: Model;
  effort: Effort;
  permissionMode: PermissionMode;
  fastMode: boolean;
  notifyReplyFinished: boolean;
  notifyNeedsYou: boolean;
  notifyFlows: boolean;
  notifyComments: boolean;
  notifyStorage: boolean;
  notificationSound: boolean;
  reportWriter: ReportWriter;
  reportPostsWithGh: boolean;
  reportAttachesActions: boolean;
  currentOrganisation: string | null;
  shortcuts: ShortcutChanges;
}

type SettableName = keyof SettableValues;

export interface SetPreferenceProps<Name extends SettableName = SettableName> {
  name: Name;
  value: SettableValues[Name];
}

export class SetPreferenceCommand<
  Name extends SettableName = SettableName,
> extends Command<void> {
  public constructor(public readonly props: SetPreferenceProps<Name>) {
    super();
  }
}
