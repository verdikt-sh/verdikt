import { Module } from "@nestjs/common";
import { CoreDatabaseModule } from "@repo/core/modules/database/database.module";
import { PickThemeCommandHandler } from "@repo/core/modules/preference/commands/pick-theme/pick-theme.command-handler";
import { SetPreferenceCommandHandler } from "@repo/core/modules/preference/commands/set-preference/set-preference.command-handler";
import { PREFERENCE_DB } from "@repo/core/modules/preference/database/preference.tables";
import { PreferenceRepository } from "@repo/core/modules/preference/database/preference/preference.repository";
import { PREFERENCE_REPOSITORY } from "@repo/core/modules/preference/database/preference/preference.repository.port";
import { PreferenceService } from "@repo/core/modules/preference/preference.service";
import { GetPreferencesQueryHandler } from "@repo/core/modules/preference/queries/get-preferences/get-preferences.query-handler";

@Module({
  providers: [
    CoreDatabaseModule.provideTables(PREFERENCE_DB),
    { provide: PREFERENCE_REPOSITORY, useClass: PreferenceRepository },
    PreferenceService,
    GetPreferencesQueryHandler,
    PickThemeCommandHandler,
    SetPreferenceCommandHandler,
  ],
  exports: [PreferenceService],
})
export class CorePreferenceModule {}
