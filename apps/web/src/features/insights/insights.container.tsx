import type { ServerConnection } from "@repo/sdk";
import { exceptionCodeOf } from "@repo/sdk/electron-client";
import type { UseQueryResult } from "@tanstack/react-query";
import { Navigate, useNavigate, useSearch } from "@tanstack/react-router";
import { type ComponentType, type ReactNode, useEffect, useRef } from "react";

import { useStorageStatus } from "~/api/storage-status.queries";
import { HeaderPortal } from "~/components/app-shell/header-slot";
import { HeaderTitle } from "~/components/app-shell/page";
import { LoadingIndicator } from "~/components/loading-indicator";
import { SharingPaused } from "~/components/sharing-paused";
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
  useInsightsStorage,
} from "~/features/insights/api/insights.queries";
import { CommentsTab } from "~/features/insights/components/comments-tab";
import { ConversationsTab } from "~/features/insights/components/conversations-tab";
import { FrictionsTab } from "~/features/insights/components/frictions-tab";
import { InsightsFilters } from "~/features/insights/components/insights-filters";
import {
  InsightsProblem,
  OwnersAndAdminsOnly,
} from "~/features/insights/components/insights-problem";
import { LoadTab } from "~/features/insights/components/load-tab";
import { OverviewTab } from "~/features/insights/components/overview-tab";
import { SkillsTab } from "~/features/insights/components/skills-tab";
import { StorageAlertBanner } from "~/features/insights/components/storage-alert-banner";
import { StorageTab } from "~/features/insights/components/storage-tab";
import { useSettled } from "~/features/insights/hooks/use-settled";
import { fullestOf } from "~/features/insights/lib/storage-alert-text";
import { useCurrentConnection } from "~/hooks/use-current-connection";
import { useSharingPause } from "~/hooks/use-sharing-pause";
import { readsInsights } from "~/lib/insights-access";
import {
  INSIGHTS_TABS,
  type InsightsSearch,
  type InsightsTab,
} from "~/lib/insights-search";
import { MESSAGES } from "~/lib/messages";

type InsightsProps = { connection: ServerConnection; chosen: InsightsSearch };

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
  overview: "Overview",
  skills: "Skills & flows",
  frictions: "Frictions",
  conversations: "Conversations",
  comments: "Comments",
  load: "Load",
  storage: "Storage",
};

const VIEWS: Record<InsightsTab, ComponentType<InsightsProps>> = {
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
  const pause = useSharingPause();
  const chosen = useSearch({ from: "/_app/insights" });

  if (isPending) {
    return <LoadingIndicator />;
  }
  if (connection === null) {
    return <Navigate to="/" replace />;
  }
  return (
    <main
      aria-label="Insights"
      className="flex h-full min-w-0 flex-1 flex-col bg-background"
    >
      <HeaderPortal slot="title">
        <HeaderTitle tone="current">Insights</HeaderTitle>
        <span className="min-w-0 truncate text-item-detail-muted">
          <span aria-hidden="true">· </span>
          {connection.organisation.name}
        </span>
      </HeaderPortal>
      {!readsInsights(connection) ? (
        <OwnersAndAdminsOnly />
      ) : pause !== null ? (
        <SharingPaused
          title={MESSAGES["INSIGHTS.PAUSED"].text}
          pause={pause}
          place="page"
        />
      ) : (
        <>
          <HeaderPortal slot="actions">
            <span className="hidden text-item-detail-muted sm:inline">
              {MESSAGES["INSIGHTS.NOT_ALLOWED"].text}
            </span>
          </HeaderPortal>
          <Insights
            key={connection.orgId}
            connection={connection}
            chosen={chosen}
          />
        </>
      )}
    </main>
  );
}

function Insights({ connection, chosen }: InsightsProps) {
  const navigate = useNavigate();
  const choices = useInsightsChoices(connection.orgId);
  const status = useStorageStatus(connection.orgId);
  const alert = fullestOf(status?.detail ?? []);
  const Shown = VIEWS[chosen.tab];
  const change = (next: Partial<InsightsSearch>) => {
    void navigate({
      to: "/insights",
      search: (search) => ({ ...search, ...next }),
      replace: true,
    });
  };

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
    <Tabs
      value={chosen.tab}
      onValueChange={(value) => {
        change({
          tab: INSIGHTS_TABS.find((tab) => tab === value) ?? chosen.tab,
        });
      }}
      className="min-h-0 flex-1"
    >
      <div className="shrink-0 overflow-x-auto overflow-y-hidden border-b px-4 scrollbar-none">
        <TabsList variant="line" aria-label="Insights">
          {INSIGHTS_TABS.map((tab) => (
            <InsightsTabTrigger key={tab} tab={tab} open={tab === chosen.tab}>
              {TAB_NAMES[tab]}
              {tab === "storage" && status?.runningOut === true && (
                <WarningDot label={MESSAGES["STORAGE.RUNNING_OUT_MARK"].text} />
              )}
            </InsightsTabTrigger>
          ))}
        </TabsList>
      </div>
      <TabsContent value={chosen.tab} className="min-h-0 overflow-y-auto">
        <div className="flex flex-col gap-4 px-4 pt-2 pb-4">
          <InsightsFilters
            chosen={chosen}
            choices={choices.data ?? null}
            onChange={change}
          />
          {alert !== undefined && (
            <StorageAlertBanner
              alert={alert}
              onOpenStorage={
                chosen.tab === "storage"
                  ? null
                  : () => {
                      change({ tab: "storage" });
                    }
              }
            />
          )}
          <Shown connection={connection} chosen={chosen} />
        </div>
      </TabsContent>
    </Tabs>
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

function Storage({ connection, chosen: { period } }: InsightsProps) {
  const storage = useInsightsStorage({ orgId: connection.orgId, period });
  return (
    <InsightsAnswer query={storage} connection={connection}>
      {(found) => (
        <StorageTab storage={found} orgId={connection.orgId} period={period} />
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
