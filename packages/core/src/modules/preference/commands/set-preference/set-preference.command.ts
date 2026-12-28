import { Command } from "@nestjs/cqrs";
import type {
  AgentChoices,
  DarkTheme,
  Effort,
  LightTheme,
  Model,
  PermissionMode,
  ReportWriter,
  ShortcutChanges,
  ThemeMode,
} from "@repo/core/modules/preference/domain/preference/preference.catalog";

interface SettableValues {
  theme: ThemeMode;
  lightTheme: LightTheme;
  darkTheme: DarkTheme;
  firstLaunch: "done";
  lastRepo: string;
  model: Model;
  effort: Effort;
  permissionMode: PermissionMode;
  fastMode: boolean;
  agent: string | null;
  defaultAgent: string | null;
  agentChoices: AgentChoices;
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
