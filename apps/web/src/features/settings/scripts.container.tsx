import { useQuery } from "@tanstack/react-query";

import { Page, PageHeader } from "~/components/app-shell/page";
import { LoadingIndicator } from "~/components/loading-indicator";
import { Button } from "~/components/ui/button";
import { useRevokeTrust } from "~/features/settings/api/trust.mutations";
import { ScriptsExplained } from "~/features/settings/components/scripts-explained";
import { SettingGroup } from "~/features/settings/components/setting-group";
import { SettingLine } from "~/features/settings/components/setting-line";
import { TrustedRepos } from "~/features/settings/components/trusted-repos";
import { SCRIPT_SETTINGS } from "~/features/settings/lib/script-settings";
import { trustedReposQuery } from "~/lib/host-queries";
import { MESSAGES } from "~/lib/messages";
import { notify, notifyFailure } from "~/lib/notify";

function NotLoaded({
  reading,
  onReadAgain,
}: {
  reading: boolean;
  onReadAgain: () => void;
}) {
  const { text, action } = MESSAGES["SCRIPT.TRUSTED_NOT_LOADED"];
  return (
    <SettingLine title={text}>
      <Button
        size="sm"
        variant="outline"
        aria-disabled={reading}
        onClick={() => {
          if (!reading) onReadAgain();
        }}
      >
        {action}
      </Button>
    </SettingLine>
  );
}

export function ScriptsContainer() {
  const trusted = useQuery(trustedReposQuery());
  const revoke = useRevokeTrust((error) => {
    notifyFailure(error, "UNEXPECTED");
  });
  const list = trusted.data;
  return (
    <Page>
      <PageHeader
        title="Scripts"
        description="A repository can prepare the worktree of each task, and clean it up."
      />
      <SettingGroup
        setting={SCRIPT_SETTINGS["trusted-repos"]}
        note="Verdikt asks again when a script changes"
      >
        {trusted.isPending && <LoadingIndicator />}
        {trusted.isError && list === undefined && (
          <NotLoaded
            reading={trusted.isFetching}
            onReadAgain={() => {
              void trusted.refetch();
            }}
          />
        )}
        {list !== undefined && (
          <TrustedRepos
            trusted={list}
            onRevoke={(repoId) => {
              revoke.mutate(repoId);
            }}
          />
        )}
      </SettingGroup>
      {!trusted.isPending && (
        <ScriptsExplained
          startsOpen={list === undefined || list.repos.length === 0}
          portRangeSize={list?.portRangeSize}
          onNotCopied={() => {
            notify("SCRIPT.TEMPLATE_NOT_COPIED");
          }}
        />
      )}
    </Page>
  );
}
