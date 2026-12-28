import { useNavigate } from "@tanstack/react-router";

import { useAgentLookups } from "~/api/agent.queries";
import { useSetPreference } from "~/api/preference.mutations";
import { BannerSlot } from "~/components/app-shell/banner-slot";
import { PageHeader } from "~/components/app-shell/page";
import { Stage } from "~/components/ui/stage";
import { VerdiktLogo } from "~/components/verdikt-logo";
import { FirstLaunchCard } from "~/features/first-launch/components/first-launch-card";
import { useConfirm } from "~/hooks/use-confirm";
import { completeFirstLaunch } from "~/lib/first-launch";
import { notify } from "~/lib/notify";

export function FirstLaunchContainer() {
  const navigate = useNavigate();
  const agents = useAgentLookups({ checkOnMount: true });
  const setPreference = useSetPreference();

  const enter = (): void => {
    completeFirstLaunch(() =>
      setPreference.mutateAsync({ name: "firstLaunch", value: "done" }),
    );
  };

  useConfirm(
    () => {
      enter();
      void navigate({ to: "/" });
    },
    agents.some(({ lookup }) => lookup.status === "found"),
  );

  return (
    <div className="flex h-dvh min-h-0 flex-col overflow-hidden bg-background">
      <div className="app-drag h-11 shrink-0" />
      <BannerSlot />
      <main className="flex min-h-0 flex-1 flex-col">
        <Stage>
          <div className="mx-auto w-full max-w-110 px-6">
            <div className="mb-5">
              <VerdiktLogo size="lg" />
            </div>
            <PageHeader
              scale="welcome"
              title="Welcome to Verdikt"
              description="Verdikt runs your coding agents on this device, one worktree per task. No account needed to start."
            />
            <FirstLaunchCard
              agents={agents}
              onCheckAgain={() => {
                for (const { checkAgain } of agents) {
                  checkAgain();
                }
              }}
              onCopied={() => {
                notify("INSTALL_COMMAND.COPIED");
              }}
              onEnter={enter}
            />
          </div>
        </Stage>
      </main>
    </div>
  );
}
