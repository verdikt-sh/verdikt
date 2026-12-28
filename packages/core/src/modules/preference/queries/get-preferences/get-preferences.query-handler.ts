import { Injectable } from "@nestjs/common";
import { type IQueryHandler, QueryHandler } from "@nestjs/cqrs";
import { PreferenceService } from "@repo/core/modules/preference/preference.service";
import { GetPreferencesQuery } from "@repo/core/modules/preference/queries/get-preferences/get-preferences.query";
import type { GetPreferencesResponseDto } from "@repo/core/modules/preference/queries/get-preferences/get-preferences.response.dto";

@QueryHandler(GetPreferencesQuery)
@Injectable()
export class GetPreferencesQueryHandler implements IQueryHandler<GetPreferencesQuery> {
  public constructor(private readonly preferences: PreferenceService) {}

  public async execute(
    _query: GetPreferencesQuery,
  ): Promise<GetPreferencesResponseDto> {
    const [
      theme,
      lightTheme,
      darkTheme,
      firstLaunch,
      lastRepo,
      model,
      effort,
      permissionMode,
      fastMode,
      agent,
      defaultAgent,
      agentChoices,
      notifyReplyFinished,
      notifyNeedsYou,
      notifyFlows,
      notifyComments,
      notifyStorage,
      notificationSound,
      reportWriter,
      reportPostsWithGh,
      reportAttachesActions,
      currentOrganisation,
      shortcuts,
    ] = await Promise.all([
      this.preferences.get("theme"),
      this.preferences.get("lightTheme"),
      this.preferences.get("darkTheme"),
      this.preferences.get("firstLaunch"),
      this.preferences.get("lastRepo"),
      this.preferences.get("model"),
      this.preferences.get("effort"),
      this.preferences.get("permissionMode"),
      this.preferences.get("fastMode"),
      this.preferences.get("agent"),
      this.preferences.get("defaultAgent"),
      this.preferences.get("agentChoices"),
      this.preferences.get("notifyReplyFinished"),
      this.preferences.get("notifyNeedsYou"),
      this.preferences.get("notifyFlows"),
      this.preferences.get("notifyComments"),
      this.preferences.get("notifyStorage"),
      this.preferences.get("notificationSound"),
      this.preferences.get("reportWriter"),
      this.preferences.get("reportPostsWithGh"),
      this.preferences.get("reportAttachesActions"),
      this.preferences.get("currentOrganisation"),
      this.preferences.get("shortcuts"),
    ]);
    return {
      theme,
      lightTheme,
      darkTheme,
      firstLaunch,
      lastRepo,
      model,
      effort,
      permissionMode,
      fastMode,
      agent,
      defaultAgent,
      agentChoices,
      notifyReplyFinished,
      notifyNeedsYou,
      notifyFlows,
      notifyComments,
      notifyStorage,
      notificationSound,
      reportWriter,
      reportPostsWithGh,
      reportAttachesActions,
      currentOrganisation,
      shortcuts,
    };
  }
}
