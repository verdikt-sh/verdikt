import { PickThemeCommand } from "@repo/core/modules/preference/commands/pick-theme/pick-theme.command";
import { SetPreferenceCommand } from "@repo/core/modules/preference/commands/set-preference/set-preference.command";
import { GetPreferencesQuery } from "@repo/core/modules/preference/queries/get-preferences/get-preferences.query";
import type { GetPreferencesResponseDto } from "@repo/core/modules/preference/queries/get-preferences/get-preferences.response.dto";
import type {
  PickThemeInput,
  PreferenceDone,
  Preferences,
  SetPreferenceInput,
} from "@repo/sdk";

export function toGetPreferencesQuery(): GetPreferencesQuery {
  return new GetPreferencesQuery();
}

export function toPreferences(
  preferences: GetPreferencesResponseDto,
): Preferences {
  return {
    theme: preferences.theme,
    lightTheme: preferences.lightTheme,
    darkTheme: preferences.darkTheme,
    firstLaunch: preferences.firstLaunch,
    lastRepo: preferences.lastRepo,
    model: preferences.model,
    effort: preferences.effort,
    permissionMode: preferences.permissionMode,
    fastMode: preferences.fastMode,
    agent: preferences.agent,
    defaultAgent: preferences.defaultAgent,
    agentChoices: preferences.agentChoices,
    notifyReplyFinished: preferences.notifyReplyFinished,
    notifyNeedsYou: preferences.notifyNeedsYou,
    notifyFlows: preferences.notifyFlows,
    notifyComments: preferences.notifyComments,
    notifyStorage: preferences.notifyStorage,
    notificationSound: preferences.notificationSound,
    reportWriter: preferences.reportWriter,
    reportPostsWithGh: preferences.reportPostsWithGh,
    reportAttachesActions: preferences.reportAttachesActions,
    currentOrganisation: preferences.currentOrganisation,
    shortcuts: preferences.shortcuts,
  };
}

export function toSetPreferenceCommand(
  input: SetPreferenceInput,
): SetPreferenceCommand {
  return new SetPreferenceCommand({ name: input.name, value: input.value });
}

export function toPickThemeCommand(input: PickThemeInput): PickThemeCommand {
  return new PickThemeCommand({ theme: input.theme });
}

export function toPreferenceDone(_done: void): PreferenceDone {
  return null;
}
