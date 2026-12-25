import { useQuery } from "@tanstack/react-query";
import { useLocation } from "@tanstack/react-router";
import { useRef } from "react";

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
import { SCRIPTS_HELP_HASH } from "~/lib/scripts-help";

function NotLoaded({
  reading,
  onReadAgain,
}: {
  reading: boolean;
  onReadAgain: (button: HTMLElement) => void;
}) {
  const { text, action } = MESSAGES["SCRIPT.TRUSTED_NOT_LOADED"];
  return (
    <SettingLine title={text}>
      <Button
        size="sm"
        variant="outline"
        aria-disabled={reading}
        onClick={(event) => {
          if (!reading) onReadAgain(event.currentTarget);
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
  const title = useRef<HTMLHeadingElement>(null);
  const askedFor = useLocation({
    select: ({ hash }) => hash === SCRIPTS_HELP_HASH,
  });
  const list = trusted.data;
  const failed =
    trusted.isError || (list === undefined && trusted.errorUpdateCount > 0);
  const readAgain = async (button: HTMLElement) => {
    const { isSuccess } = await trusted.refetch();
    const focused = document.activeElement;
    if (isSuccess && (focused === button || focused === document.body)) {
      title.current?.focus();
    }
  };
  return (
    <Page>
      <PageHeader
        title="Scripts"
        description="A repository can prepare the worktree of each task, and clean it up."
      />
      <SettingGroup
        setting={SCRIPT_SETTINGS["trusted-repos"]}
        titleRef={title}
        note="Verdikt asks again when a script or an MCP server changes"
      >
        {trusted.isPending && !failed && <LoadingIndicator />}
        {failed && (
          <NotLoaded
            reading={trusted.isFetching}
            onReadAgain={(button) => {
              void readAgain(button);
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
      {(failed || list !== undefined) && (
        <ScriptsExplained
          needed={list === undefined || list.repos.length === 0}
          askedFor={askedFor}
          portRangeSize={list?.portRangeSize}
          onNotCopied={() => {
            notify("SCRIPT.TEMPLATE_NOT_COPIED");
          }}
        />
      )}
    </Page>
  );
}
