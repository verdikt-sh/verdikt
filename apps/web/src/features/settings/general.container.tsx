import type { Agent, ReportWriter } from "@repo/sdk";
import { useQuery } from "@tanstack/react-query";

import { useSavePreference } from "~/api/preference.mutations";
import { usePreferences } from "~/api/preference.queries";
import { useCheckReleasesNow } from "~/api/release.queries";
import { useReportWriterAgent } from "~/api/report-writer.queries";
import { Page, PageHeader } from "~/components/app-shell/page";
import { useChangeCommandInstall } from "~/features/settings/api/command-install.mutations";
import { useCommandInstall } from "~/features/settings/api/command-install.queries";
import { CommandLineRow } from "~/features/settings/components/command-line-row";
import {
  SettingGroup,
  SettingNote,
} from "~/features/settings/components/setting-group";
import {
  SettingChoice,
  SettingSwitch,
} from "~/features/settings/components/setting-line";
import { UpdatesRow } from "~/features/settings/components/updates-row";
import { useUpdateState } from "~/features/settings/hooks/use-update-state";
import { GENERAL_SETTINGS } from "~/features/settings/lib/general-settings";
import { installUpdate, moveToApplications } from "~/lib/host";
import { hostInfoQuery } from "~/lib/host-queries";
import { notifySaveRefused } from "~/lib/notify";

type WriterOption = { value: ReportWriter; label: string };

function writersOf({ shortLabel }: Agent): WriterOption[] {
  return [
    { value: "agent", label: shortLabel },
    { value: "as-is", label: "Me" },
  ];
}

function About() {
  const { data: app } = useQuery(hostInfoQuery());
  const update = useUpdateState();
  const checkNow = useCheckReleasesNow();
  const { data: install = null } = useCommandInstall();
  const change = useChangeCommandInstall();
  return (
    <SettingGroup title="About">
      <UpdatesRow
        update={update}
        onCheckNow={() => {
          checkNow.mutate();
        }}
        onInstall={installUpdate}
        onMove={moveToApplications}
      />
      <CommandLineRow
        install={install}
        changing={change.isPending}
        onChange={change.mutate}
      />
      {app !== undefined && (
        <SettingNote>
          Verdikt {app.version} · {app.channel} channel · MIT licence
        </SettingNote>
      )}
    </SettingGroup>
  );
}

function ProblemReports() {
  const writer = useReportWriterAgent() ?? null;
  const preferences = usePreferences();
  const savePreference = useSavePreference(notifySaveRefused);
  if (preferences.data === undefined) {
    return null;
  }
  return (
    <SettingGroup title="Problem reports">
      {writer !== null && (
        <SettingChoice
          setting={GENERAL_SETTINGS["report-writer"]}
          value={preferences.data.reportWriter}
          options={writersOf(writer)}
          onValueChange={(value) => {
            savePreference({ name: "reportWriter", value });
          }}
        />
      )}
      <SettingSwitch
        setting={GENERAL_SETTINGS["report-with-gh"]}
        detail="When it is signed in. Otherwise, your browser opens."
        checked={preferences.data.reportPostsWithGh}
        onCheckedChange={(value) => {
          savePreference({ name: "reportPostsWithGh", value });
        }}
      />
      <SettingSwitch
        setting={GENERAL_SETTINGS["report-actions"]}
        detail="Their names only. Your prompts are never attached."
        checked={preferences.data.reportAttachesActions}
        onCheckedChange={(value) => {
          savePreference({ name: "reportAttachesActions", value });
        }}
      />
    </SettingGroup>
  );
}

export function GeneralContainer() {
  return (
    <Page>
      <PageHeader title="General" />
      <About />
      <ProblemReports />
    </Page>
  );
}
