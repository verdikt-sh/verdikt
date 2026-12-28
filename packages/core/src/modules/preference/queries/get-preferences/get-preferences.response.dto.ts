import type {
  AgentChoices,
  DarkTheme,
  Effort,
  FirstLaunch,
  LightTheme,
  Model,
  PermissionMode,
  ReportWriter,
  ShortcutChanges,
  ThemeMode,
} from "@repo/core/modules/preference/domain/preference/preference.catalog";

export interface GetPreferencesResponseDto {
  theme: ThemeMode;
  lightTheme: LightTheme;
  darkTheme: DarkTheme;
  firstLaunch: FirstLaunch;
  lastRepo: string | null;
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
