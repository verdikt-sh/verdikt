import type { RunnersOf } from "@repo/host/command/command-plan";
import { PreferenceListRunner } from "@repo/host/command/runners/preference/preference-list.runner";
import { PreferenceSetRunner } from "@repo/host/command/runners/preference/preference-set.runner";
import { PreferenceThemeRunner } from "@repo/host/command/runners/preference/preference-theme.runner";

export const preferenceRunners: RunnersOf<"preference"> = {
  "preference list": new PreferenceListRunner(),
  "preference set": new PreferenceSetRunner(),
  "preference theme": new PreferenceThemeRunner(),
};
