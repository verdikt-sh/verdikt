import type { ServerConnection } from "@repo/sdk";
import { exceptionCodeOf } from "@repo/sdk/electron-client";
import type { UseQueryResult } from "@tanstack/react-query";
import { Link, useNavigate, useSearch } from "@tanstack/react-router";
import {
  type ComponentType,
  type ReactNode,
  useEffect,
  useRef,
  useState,
} from "react";

import { useServerStorage } from "~/api/server-storage.queries";
import { useStorageStatus } from "~/api/storage-status.queries";
import { HeaderPortal } from "~/components/app-shell/header-slot";
import { LoadingIndicator } from "~/components/loading-indicator";
import { SharingPaused } from "~/components/sharing-paused";
import { StorageAlertBanner } from "~/components/storage-alert-banner";
import { Button } from "~/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "~/components/ui/tabs";
import { WarningDot } from "~/components/ui/warning-dot";
import {
  useInsightsChoices,
  useInsightsComments,
  useInsightsConversations,
  useInsightsFrictions,
  useInsightsLoad,
  useInsightsOverview,
  useInsightsSkills,
} from "~/features/insights/api/insights.queries";
import { CommentsTab } from "~/features/insights/components/comments-tab";
import { ConversationsTab } from "~/features/insights/components/conversations-tab";
import { CostsTab } from "~/features/insights/components/costs/costs-tab";
import { FrictionsTab } from "~/features/insights/components/frictions-tab";
import { InsightsFilters } from "~/features/insights/components/insights-filters";
import { InsightsProblem } from "~/features/insights/components/insights-problem";
import { InsightsTitle } from "~/features/insights/components/insights-title";
import { LoadTab } from "~/features/insights/components/load-tab";
import { NotSendingNotice } from "~/features/insights/components/not-sending-notice";
import { OverviewTab } from "~/features/insights/components/overview-tab";
import { SkillsTab } from "~/features/insights/components/skills-tab";
import { StorageTab } from "~/features/insights/components/storage-tab";
import {
  ShowsMembers,
  useShowsMembers,
} from "~/features/insights/hooks/use-shows-members";
import { readsWhoSends } from "~/features/insights/lib/not-sending";
import { useCurrentConnection } from "~/hooks/use-current-connection";
import { useSettled } from "~/hooks/use-settled";
import { useSharingPause } from "~/hooks/use-sharing-pause";
import { insightsTabsOf, readsEveryone } from "~/lib/insights-access";
import type { InsightsSearch, InsightsTab } from "~/lib/insights-search";
import { MESSAGES } from "~/lib/messages";
import { fullestOf } from "~/lib/storage-alert-text";

type InsightsProps = { connection: ServerConnection; chosen: InsightsSearch };

type ViewProps = InsightsProps & {
  onChange: (next: Partial<InsightsSearch>) => void;
};

type TabbedInsightsProps = InsightsProps & { tabs: readonly InsightsTab[] };

type ServerTab = Exclude<InsightsTab, "costs">;

type ServerInsightsProps = ViewProps & { tab: ServerTab };

type CostsProps = {
  connection: ServerConnection | null;
  scrollParent: HTMLElement | null;
};

type InsightsTabTriggerProps = {
  tab: InsightsTab;
  open: boolean;
  children: ReactNode;
};

type InsightsAnswerProps<Answer> = {
  query: UseQueryResult<Answer>;
  connection: ServerConnection;
  children: (answer: Answer) => ReactNode;
};

const TAB_NAMES: Record<InsightsTab, string> = {
  costs: "Costs",
  overview: "Overview",
  skills: "Skills & flows",
  frictions: "Frictions",
  conversations: "Conversations",
  comments: "Comments",
  load: "Load",
  storage: "Storage",
};

const VIEWS: Record<ServerTab, ComponentType<ViewProps>> = {
  overview: Overview,
  skills: Skills,
  frictions: Frictions,
  conversations: Conversations,
  comments: Comments,
  load: Load,
  storage: Storage,
};

function filtersOf({ connection, chosen }: InsightsProps) {
  return {
    orgId: connection.orgId,
    period: chosen.period,
    repo: chosen.repo ?? null,
    member: chosen.member ?? null,
  };
}

function isNarrowed({ repo, member }: InsightsSearch): boolean {
  return repo !== undefined || member !== undefined;
}

export function InsightsContainer() {
  const { connection, isPending } = useCurrentConnection();
  const chosen = useSearch({ from: "/_app/insights" });

  if (isPending) {
    return <LoadingIndicator />;
  }
  const tabs = connection === null ? [] : insightsTabsOf(connection);
  return (
    <main
      aria-label="Insights"
      className="flex h-full min-w-0 flex-1 flex-col bg-background"
    >
      {connection !== null && tabs.length > 1 ? (
        <ShowsMembers value={readsEveryone(connection)}>
          <Insights
            key={`${connection.orgId}/${connection.account.role}`}
            connection={connection}
            chosen={chosen}
            tabs={tabs}
          />
        </ShowsMembers>
      ) : (
        <CostsAlone key={connection?.orgId ?? "mine"} connection={connection} />
      )}
    </main>
  );
}

function CostsAlone({ connection }: Pick<CostsProps, "connection">) {
  const [scrollParent, setScrollParent] = useState<HTMLElement | null>(null);
  return (
    <div
      ref={setScrollParent}
      data-scroll-restoration-id="insights:costs"
      className="min-h-0 flex-1 overflow-y-auto px-4 pt-2 pb-4"
    >
      <Costs connection={connection} scrollParent={scrollParent} />
    </div>
  );
}

function Costs({ connection, scrollParent }: CostsProps) {
  const managed = connection !== null && readsEveryone(connection);
  return (
    <CostsTab
      space={
        connection === null
          ? { kind: "mine" }
          : { kind: "organisation", orgId: connection.orgId }
      }
      organisation={connection?.organisation.name ?? null}
      managed={managed}
      notSending={
        managed && <NotSendingNotice tab="costs" connection={connection} />
      }
      scrollParent={scrollParent}
    />
  );
}

function Insights({ connection, chosen: asked, tabs }: TabbedInsightsProps) {
  const showsMembers = useShowsMembers();
  const chosen = showsMembers ? asked : { ...asked, member: undefined };
  const navigate = useNavigate();
  const [scrollParent, setScrollParent] = useState<HTMLElement | null>(null);
  const status = useStorageStatus(connection.orgId);
  const tab = tabs.find((known) => known === chosen.tab) ?? "costs";
  const change = (next: Partial<InsightsSearch>) => {
    void navigate({
      from: "/insights",
      to: "/insights",
      search: (search) => ({ ...search, ...next }),
      replace: true,
    });
  };

  return (
    <Tabs
      value={tab}
      onValueChange={(value) => {
        change({ tab: tabs.find((known) => known === value) ?? tab });
      }}
      className="min-h-0 flex-1"
    >
      <div className="shrink-0 border-b">
        <div className="more-to-scroll-x overflow-x-auto overflow-y-hidden px-4 scrollbar-none">
          <TabsList variant="line" aria-label="Insights">
            {tabs.map((known) => (
              <InsightsTabTrigger key={known} tab={known} open={known === tab}>
                {TAB_NAMES[known]}
                {known === "storage" && status?.runningOut === true && (
                  <WarningDot
                    label={MESSAGES["STORAGE.RUNNING_OUT_MARK"].text}
                  />
                )}
              </InsightsTabTrigger>
            ))}
          </TabsList>
        </div>
      </div>
      <TabsContent
        key={tab}
        ref={setScrollParent}
        value={tab}
        data-scroll-restoration-id={`insights:${tab}`}
        className="min-h-0 overflow-y-auto"
      >
        <div className="flex flex-col gap-4 px-4 pt-2 pb-4">
          {tab === "costs" ? (
            <Costs connection={connection} scrollParent={scrollParent} />
          ) : (
            <ServerInsights
              tab={tab}
              connection={connection}
              chosen={chosen}
              onChange={change}
            />
          )}
        </div>
      </TabsContent>
    </Tabs>
  );
}

function ServerInsights(shown: ServerInsightsProps) {
  const pause = useSharingPause();
  const showsMembers = useShowsMembers();
  const { name } = shown.connection.organisation;
  return (
    <>
      <InsightsTitle scope={showsMembers ? name : `${name} · Your work`} />
      {pause === null ? (
        <>
          {showsMembers && (
            <HeaderPortal slot="actions">
              {shown.tab === "storage" ? (
                <Button asChild variant="ghost" size="sm">
                  <Link
                    to="/settings/server-storage"
                    aria-label="Change the rules in Settings"
                  >
                    <span className="sm:hidden">Rules</span>
                    <span className="hidden sm:inline">
                      Change the rules in Settings
                    </span>
                  </Link>
                </Button>
              ) : (
                <span className="hidden text-item-detail-muted sm:inline">
                  {MESSAGES["INSIGHTS.NOT_ALLOWED"].text}
                </span>
              )}
            </HeaderPortal>
          )}
          <ServerFigures {...shown} />
        </>
      ) : (
        <SharingPaused
          title={MESSAGES["INSIGHTS.PAUSED"].text}
          pause={pause}
          place="page"
        />
      )}
    </>
  );
}

function ServerFigures({
  tab,
  connection,
  chosen,
  onChange,
}: ServerInsightsProps) {
  const choices = useInsightsChoices(connection.orgId);
  const status = useStorageStatus(connection.orgId);
  const alert = fullestOf(status?.detail ?? []);
  const showsMembers = useShowsMembers();
  const Shown = VIEWS[tab];

  if (
    choices.isError &&
    (choices.data === undefined || closes(choices.error))
  ) {
    return (
      <InsightsProblem
        error={choices.error}
        connection={connection}
        onRetry={() => {
          void choices.refetch();
        }}
      />
    );
  }
  return (
    <>
      {tab !== "storage" && (
        <InsightsFilters
          chosen={chosen}
          choices={choices.data ?? null}
          onChange={onChange}
        >
          {showsMembers && readsWhoSends(tab) && (
            <NotSendingNotice tab={tab} connection={connection} />
          )}
        </InsightsFilters>
      )}
      {alert !== undefined && (
        <StorageAlertBanner alert={alert} offersSettings />
      )}
      <Shown connection={connection} chosen={chosen} onChange={onChange} />
    </>
  );
}

function InsightsTabTrigger({ tab, open, children }: InsightsTabTriggerProps) {
  const trigger = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const shown = trigger.current;
    const strip = shown?.parentElement;
    if (!open || shown === null || !strip) {
      return;
    }
    const show = () => {
      shown.scrollIntoView({ block: "nearest", inline: "nearest" });
    };
    show();
    const resizes = new ResizeObserver(show);
    resizes.observe(strip);
    return () => {
      resizes.disconnect();
    };
  }, [open]);

  return (
    <TabsTrigger ref={trigger} value={tab}>
      {children}
    </TabsTrigger>
  );
}

function Overview({ connection, chosen }: InsightsProps) {
  const overview = useInsightsOverview(filtersOf({ connection, chosen }));
  return (
    <InsightsAnswer query={overview} connection={connection}>
      {(found) => <OverviewTab overview={found} />}
    </InsightsAnswer>
  );
}

function Skills({ connection, chosen }: InsightsProps) {
  const { level, caller } = chosen;
  const skills = useInsightsSkills({
    ...filtersOf({ connection, chosen }),
    level: level ?? null,
    caller: caller ?? null,
  });
  return (
    <InsightsAnswer query={skills} connection={connection}>
      {(found) => (
        <SkillsTab
          skills={found}
          narrowed={
            isNarrowed(chosen) || level !== undefined || caller !== undefined
          }
        />
      )}
    </InsightsAnswer>
  );
}

function Frictions({ connection, chosen }: InsightsProps) {
  const search = useSettled(chosen.search.trim());
  const frictions = useInsightsFrictions({
    ...filtersOf({ connection, chosen }),
    search,
  });
  return (
    <InsightsAnswer query={frictions} connection={connection}>
      {(found) => (
        <FrictionsTab
          frictions={found}
          narrowed={isNarrowed(chosen) || search !== ""}
        />
      )}
    </InsightsAnswer>
  );
}

function Conversations({ connection, chosen }: InsightsProps) {
  const conversations = useInsightsConversations(
    filtersOf({ connection, chosen }),
  );
  return (
    <InsightsAnswer query={conversations} connection={connection}>
      {(found) => (
        <ConversationsTab conversations={found} narrowed={isNarrowed(chosen)} />
      )}
    </InsightsAnswer>
  );
}

function Comments({ connection, chosen }: InsightsProps) {
  const comments = useInsightsComments(filtersOf({ connection, chosen }));
  return (
    <InsightsAnswer query={comments} connection={connection}>
      {(found) => (
        <CommentsTab comments={found} narrowed={isNarrowed(chosen)} />
      )}
    </InsightsAnswer>
  );
}

function Load({ connection, chosen }: InsightsProps) {
  const load = useInsightsLoad(filtersOf({ connection, chosen }));
  return (
    <InsightsAnswer query={load} connection={connection}>
      {(found) => <LoadTab load={found} narrowed={isNarrowed(chosen)} />}
    </InsightsAnswer>
  );
}

function Storage({ connection, chosen: { period }, onChange }: ViewProps) {
  const storage = useServerStorage({ orgId: connection.orgId, period });
  return (
    <InsightsAnswer query={storage} connection={connection}>
      {(found) => (
        <StorageTab
          storage={found}
          orgId={connection.orgId}
          period={period}
          onPeriod={(next) => {
            onChange({ period: next });
          }}
        />
      )}
    </InsightsAnswer>
  );
}

function InsightsAnswer<Answer>({
  query,
  connection,
  children,
}: InsightsAnswerProps<Answer>) {
  const { data, isError, error, refetch } = query;
  if (isError && (data === undefined || closes(error))) {
    return (
      <InsightsProblem
        error={error}
        connection={connection}
        onRetry={() => {
          void refetch();
        }}
      />
    );
  }
  if (data === undefined) {
    return <LoadingIndicator />;
  }
  return children(data);
}

function closes(error: unknown): boolean {
  const code = exceptionCodeOf(error);
  return code === "SERVER.NOT_ALLOWED" || code === "SERVER.TOO_OLD";
}
