import type { ReportWriter } from "@repo/sdk";

import { useSavePreference } from "~/api/preference.mutations";
import { usePreferences } from "~/api/preference.queries";
import { Page, PageHeader } from "~/components/app-shell/page";
import { SettingGroup } from "~/features/settings/components/setting-group";
import {
  SettingChoice,
  SettingSwitch,
} from "~/features/settings/components/setting-line";
import { REPORT_SETTINGS } from "~/features/settings/lib/report-settings";
import { notifySaveRefused } from "~/lib/notify";

const WRITERS = [
  { value: "claude", label: "Claude" },
  { value: "as-is", label: "Me" },
] as const satisfies { value: ReportWriter; label: string }[];

export function ReportsContainer() {
  const preferences = usePreferences();
  const savePreference = useSavePreference(notifySaveRefused);

  if (preferences.data === undefined) {
    return null;
  }
  return (
    <Page>
      <PageHeader
        title="Reports"
        description="What Report a problem does by default."
      />
      <SettingGroup title="Problem reports">
        <SettingChoice
          setting={REPORT_SETTINGS["report-writer"]}
          value={preferences.data.reportWriter}
          options={WRITERS}
          onValueChange={(value) => {
            savePreference({ name: "reportWriter", value });
          }}
        />
        <SettingSwitch
          setting={REPORT_SETTINGS["report-with-gh"]}
          detail="When it is signed in. Otherwise, your browser opens."
          checked={preferences.data.reportPostsWithGh}
          onCheckedChange={(value) => {
            savePreference({ name: "reportPostsWithGh", value });
          }}
        />
        <SettingSwitch
          setting={REPORT_SETTINGS["report-actions"]}
          detail="Their names only. Your prompts are never attached."
          checked={preferences.data.reportAttachesActions}
          onCheckedChange={(value) => {
            savePreference({ name: "reportAttachesActions", value });
          }}
        />
      </SettingGroup>
    </Page>
  );
}
