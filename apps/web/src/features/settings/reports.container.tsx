import type { ReportWriter } from "@repo/sdk";

import { useSavePreference } from "~/api/preference.mutations";
import { usePreferences } from "~/api/preference.queries";
import { Page, PageHeader } from "~/components/app-shell/page";
import { Card } from "~/components/ui/card";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "~/components/ui/select";
import { SettingsRow } from "~/features/settings/components/settings-row";
import { SwitchRow } from "~/features/settings/components/switch-row";
import { notifySaveRefused } from "~/lib/notify";

const WRITERS = [
  { writer: "claude", label: "Claude" },
  { writer: "as-is", label: "Me, as is" },
] as const satisfies { writer: ReportWriter; label: string }[];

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
      <Card size="list">
        <SettingsRow
          title="Who writes the issue"
          description="Can be changed in each report."
        >
          <Select
            value={preferences.data.reportWriter}
            onValueChange={(chosen) => {
              const value = WRITERS.find(
                ({ writer }) => writer === chosen,
              )?.writer;
              if (value !== undefined) {
                savePreference({ name: "reportWriter", value });
              }
            }}
          >
            <SelectTrigger size="sm" aria-label="Who writes the issue">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {WRITERS.map(({ writer, label }) => (
                <SelectItem key={writer} value={writer}>
                  {label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </SettingsRow>
        <SwitchRow
          title="Post with gh when signed in"
          description="Otherwise in the browser."
          checked={preferences.data.reportPostsWithGh}
          onCheckedChange={(value) => {
            savePreference({ name: "reportPostsWithGh", value });
          }}
        />
        <SwitchRow
          title="Attach recent actions"
          description="The names of what you last did, never their content."
          checked={preferences.data.reportAttachesActions}
          onCheckedChange={(value) => {
            savePreference({ name: "reportAttachesActions", value });
          }}
        />
        <SettingsRow
          title="Prompts"
          description="Never attached: the repository is public."
        >
          <span className="text-note-muted">Always off</span>
        </SettingsRow>
      </Card>
    </Page>
  );
}
