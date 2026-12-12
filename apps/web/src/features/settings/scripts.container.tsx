import { useQuery } from "@tanstack/react-query";

import { Page, PageHeader, PageSection } from "~/components/app-shell/page";
import { LoadingIndicator } from "~/components/loading-indicator";
import { useRevokeTrust } from "~/features/settings/api/trust.mutations";
import { ScriptsExplained } from "~/features/settings/components/scripts-explained";
import { TrustedRepos } from "~/features/settings/components/trusted-repos";
import { trustedReposQuery } from "~/lib/host-queries";
import { MESSAGES } from "~/lib/messages";
import { notifyFailure } from "~/lib/notify";

export function ScriptsContainer() {
  const trusted = useQuery(trustedReposQuery());
  const revoke = useRevokeTrust();
  return (
    <Page>
      <PageHeader
        title="Scripts"
        description="Each task gets its own worktree. Two scripts in the repo prepare it and clean it up."
      />
      <div className="flex flex-col gap-4">
        <ScriptsExplained portRangeSize={trusted.data?.portRangeSize} />
        <PageSection title="Repositories you trust">
          {trusted.isPending && <LoadingIndicator />}
          {trusted.isError && (
            <p className="text-row-muted">
              {MESSAGES["SCRIPT.TRUSTED_NOT_LOADED"].text}
            </p>
          )}
          {trusted.isSuccess && (
            <TrustedRepos
              repos={trusted.data.repos}
              onRevoke={(repoId) => {
                revoke.mutate(repoId, {
                  onError: (error) => {
                    notifyFailure(error, "UNEXPECTED");
                  },
                });
              }}
            />
          )}
          <p className="mt-2 text-note-muted">
            Verdikt asks again, with the diff, as soon as a script changes.
          </p>
        </PageSection>
      </div>
    </Page>
  );
}
