import type { Automation, AutomationDetail } from "@repo/sdk";
import { Link, useNavigate, useParams } from "@tanstack/react-router";
import { CalendarClock, LoaderCircle, Play } from "lucide-react";
import { Fragment, useState } from "react";

import { useAgentNames } from "~/api/agent.queries";
import { useRunAutomation } from "~/api/automation.mutations";
import { useAutomation, useAutomations } from "~/api/automation.queries";
import { useFlow } from "~/api/flow.queries";
import { HeaderPortal } from "~/components/app-shell/header-slot";
import { useOtherSpacePage } from "~/components/app-shell/other-space-page";
import { Page, PageHeader } from "~/components/app-shell/page";
import { AutomationsBreadcrumb } from "~/components/automations-breadcrumb";
import { LoadingIndicator } from "~/components/loading-indicator";
import { Button, buttonVariants } from "~/components/ui/button";
import { Empty } from "~/components/ui/empty";
import { AutomationMenu } from "~/features/automations/components/automation-menu";
import { AutomationSwitch } from "~/features/automations/components/automation-switch";
import { MovedBanner } from "~/features/automations/components/elsewhere-banner";
import { HistoryList } from "~/features/automations/components/history-list";
import { NotLoaded } from "~/features/automations/components/not-loaded";
import { PauseBanner } from "~/features/automations/components/pause-banner";
import { SecretsBanner } from "~/features/automations/components/secrets-banner";
import { useClose } from "~/hooks/use-close";
import { useShownSpace } from "~/hooks/use-current-organisation";
import { useNow } from "~/hooks/use-now";
import {
  flowTokenOf,
  secretsToType,
  shownPauseOf,
} from "~/lib/automation-state";
import { cn } from "~/lib/cn";
import { inputValueWords } from "~/lib/flow-input";
import { MESSAGES } from "~/lib/messages";
import { isAroundToday, momentWords } from "~/lib/moment";
import { notifyFailure } from "~/lib/notify";
import { scheduleWords } from "~/lib/schedule";

const VALUE_AT_MOST = 40;

function nextWords({ enabled, pause, nextRunAt }: Automation, now: Date) {
  if (!enabled) {
    return "Off";
  }
  if (pause !== null) {
    return "Paused";
  }
  if (nextRunAt === null) {
    return null;
  }
  const at = new Date(nextRunAt);
  const words = momentWords(at, now);
  return `Next run ${isAroundToday(at, now) ? words.toLowerCase() : words}`;
}

function shortened(text: string): string {
  const [line = ""] = text.split("\n");
  const characters = Array.from(line);
  return line === text && characters.length <= VALUE_AT_MOST
    ? text
    : `${characters.slice(0, VALUE_AT_MOST).join("").trimEnd()}…`;
}

function useInputWords({
  automation: { flow },
  launchText,
  inputs,
}: AutomationDetail): string[] {
  const read = useFlow(flow.id).flow;
  const known = read?.inputs ?? [];
  if (launchText !== null) {
    return read === null || read.launchAsk === "text"
      ? [shortened(launchText)]
      : [];
  }
  return Object.entries(inputs).flatMap(([name, value]) => {
    const input = known.find((one) => one.name === name);
    const words = input === undefined ? value : inputValueWords(input, value);
    return words.length > VALUE_AT_MOST || words.includes("\n")
      ? []
      : [`${(input?.label ?? name).toLowerCase()} ${words}`];
  });
}

function About({ detail }: { detail: AutomationDetail }) {
  const { automation } = detail;
  const now = useNow();
  const next = nextWords(automation, now);
  const token = flowTokenOf(automation.flow);
  const flowId = automation.flow.id;
  const nameOf = useAgentNames();
  const facts = [
    ...useInputWords(detail),
    ...(detail.agent === null ? [] : [`with ${nameOf(detail.agent.id)}`]),
    scheduleWords(automation.cron),
    ...(next === null ? [] : [next]),
  ];
  return (
    <p className="mt-3 flex flex-wrap items-center gap-x-2 gap-y-1 text-row-muted">
      {flowId === null ? (
        <span className="font-mono">{token}</span>
      ) : (
        <Link
          to="/flows/$flowId"
          params={{ flowId }}
          className="rounded-sm font-mono outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50"
        >
          {token}
        </Link>
      )}
      {facts.map((fact) => (
        <Fragment key={fact}>
          <span aria-hidden="true">·</span>
          <span className="tabular-nums">{fact}</span>
        </Fragment>
      ))}
    </p>
  );
}

function HistoryActions({ automation }: { automation: Automation }) {
  const run = useRunAutomation();
  const { id, repoMissing } = automation;
  if (repoMissing) {
    return <AutomationMenu automation={automation} edit="always" />;
  }
  return (
    <>
      <AutomationSwitch automation={automation} />
      <Button
        variant="outline"
        size="sm"
        className="ml-2"
        aria-busy={run.isPending ? true : undefined}
        onClick={() => {
          if (run.isPending) {
            return;
          }
          run.mutate(
            { id },
            {
              onError: (error) => {
                notifyFailure(error, "AUTOMATION.NOT_RUN");
              },
            },
          );
        }}
      >
        {run.isPending ? (
          <LoaderCircle
            aria-hidden="true"
            data-icon="inline-start"
            className="animate-spin motion-reduce:animate-pulse!"
          />
        ) : (
          <Play aria-hidden="true" data-icon="inline-start" />
        )}
        <span className="max-md:sr-only">Run now</span>
      </Button>
      <Link
        to="/automations/$automationId/edit"
        params={{ automationId: id }}
        className={cn(
          buttonVariants({ variant: "ghost-muted", size: "sm" }),
          "max-md:hidden",
        )}
      >
        Edit
      </Link>
      <AutomationMenu automation={automation} edit="narrow" />
    </>
  );
}

function History({ detail }: { detail: AutomationDetail }) {
  const [scroll, setScroll] = useState<HTMLElement | null>(null);
  const { automation } = detail;
  const { runsHere } = automation;
  const [ranHere, setRanHere] = useState(runsHere);
  if (runsHere && !ranHere) {
    setRanHere(true);
  }
  const moved = !runsHere && (ranHere || automation.lastRun !== null);
  const pause = shownPauseOf(automation);
  const secrets = secretsToType(automation);
  return (
    <>
      <HeaderPortal slot="actions">
        <HistoryActions automation={automation} />
      </HeaderPortal>
      {moved && <MovedBanner />}
      {secrets.length > 0 && (
        <SecretsBanner automation={automation} secrets={secrets} />
      )}
      {pause !== null && <PauseBanner automation={automation} pause={pause} />}
      <div ref={setScroll} className="min-h-0 flex-1 overflow-y-auto">
        <Page width="wide">
          <PageHeader scale="view" title={automation.name} />
          <About detail={detail} />
          <HistoryList
            automationId={automation.id}
            runsHere={runsHere}
            scrollParent={scroll}
          />
        </Page>
      </div>
    </>
  );
}

function useShownAutomation(id: string) {
  const { detail, ...read } = useAutomation(id);
  const listed = useAutomations(useShownSpace().current).automations?.find(
    (automation) => automation.id === id,
  );
  return {
    ...read,
    detail:
      detail === null || listed === undefined
        ? detail
        : { ...detail, automation: listed },
  };
}

export function AutomationHistoryContainer() {
  const automationId = useParams({
    from: "/_app/automations/$automationId",
    select: (params) => params.automationId,
  });
  const { detail, loading, failed, reread } = useShownAutomation(automationId);
  const otherSpace = useOtherSpacePage("automation", detail?.automation);
  const navigate = useNavigate();
  useClose(() => {
    void navigate({ to: "/automations" });
  });
  return (
    <main
      aria-label="Automation"
      className="flex h-full min-w-0 flex-1 flex-col bg-background"
    >
      <HeaderPortal slot="title">
        <AutomationsBreadcrumb here={detail?.automation.name ?? ""} />
      </HeaderPortal>
      {detail !== null ? (
        (otherSpace ?? <History key={automationId} detail={detail} />)
      ) : loading ? (
        <LoadingIndicator />
      ) : failed ? (
        <NotLoaded code="AUTOMATION.NOT_LOADED" onRetry={reread} />
      ) : (
        <div className="mt-30">
          <Empty
            frame="none"
            icon={<CalendarClock aria-hidden="true" className="size-4" />}
            title={MESSAGES["AUTOMATION.GONE"].text}
          >
            It was deleted.
          </Empty>
        </div>
      )}
    </main>
  );
}
