import type {
  Effort,
  FirstLaunch,
  Model,
  PermissionMode,
  ReportWriter,
  Shortcuts,
  Theme,
} from "@repo/core/modules/preference/domain/preference/preference.catalog";

export interface GetPreferencesResponseDto {
  theme: Theme;
  firstLaunch: FirstLaunch;
  lastRepo: string | null;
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
  shortcuts: Shortcuts;
}
