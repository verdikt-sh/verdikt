import { useQuery } from "@tanstack/react-query";

import { useClaudeCode } from "~/api/claude-code.queries";
import { useCheckReleasesNow } from "~/api/release.queries";
import { Page, PageHeader } from "~/components/app-shell/page";
import { AboutCard } from "~/features/settings/components/about-card";
import { useUpdateState } from "~/features/settings/hooks/use-update-state";
import { installUpdate, moveToApplications } from "~/lib/host";
import { hostInfoQuery } from "~/lib/host-queries";

export function AboutContainer() {
  const hostInfo = useQuery(hostInfoQuery());
  const claudeCode = useClaudeCode();
  const update = useUpdateState();
  const checkNow = useCheckReleasesNow();

  if (hostInfo.data === undefined) {
    return null;
  }
  return (
    <Page>
      <PageHeader title="About" />
      <AboutCard
        version={hostInfo.data.version}
        channel={hostInfo.data.channel}
        claudeCode={claudeCode.lookup}
        onCheckAgain={claudeCode.checkAgain}
        update={update}
        onCheckNow={() => {
          checkNow.mutate();
        }}
        onInstall={installUpdate}
        onMove={moveToApplications}
      />
    </Page>
  );
}
