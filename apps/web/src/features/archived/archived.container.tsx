import type { ArchivedAutomations, ArchivedList as Archived } from "@repo/sdk";
import { useQuery } from "@tanstack/react-query";
import { useNavigate, useSearch } from "@tanstack/react-router";
import { useDeferredValue, useEffect, useState } from "react";

import { useAnyAgentLaunchBlock } from "~/api/agent.queries";
import {
  useArchivedAutomations,
  useConversationsHere,
} from "~/api/archive.queries";
import { type LabelsByTask, useLabelsByTask } from "~/api/label.queries";
import { useSessionsBeingRestored } from "~/api/session.mutations";
import { useTasksBeingRestored } from "~/api/task.mutations";
import { HeaderPortal } from "~/components/app-shell/header-slot";
import { HeaderTitle } from "~/components/app-shell/page";
import { ErrorLine } from "~/components/error-line";
import { LoadingIndicator } from "~/components/loading-indicator";
import { ArchivedEmpty } from "~/features/archived/components/archived-empty";
import { ArchivedFilter } from "~/features/archived/components/archived-filter";
import { ArchivedList } from "~/features/archived/components/archived-list";
import type { RowRestore } from "~/features/archived/components/archived-row";
import { ArchivedSearch } from "~/features/archived/components/archived-search";
import {
  archivedCount,
  archivedRows,
  prepareWhenIdle,
} from "~/features/archived/lib/archived-rows";
import { useShownSpace } from "~/hooks/use-current-organisation";
import { sessionRestoreTarget, useRestore } from "~/hooks/use-restore";
import { useRestoreArchivedConversation } from "~/hooks/use-restore-archived-conversation";
import {
  type ArchivedFolds,
  withFold,
  withNothingClosed,
} from "~/lib/archived-folds";
import {
  keptArchivedFolds,
  keptArchivedOffset,
  rememberArchivedFolds,
  rememberArchivedPlace,
} from "~/lib/archived-place";
import type { ArchivedFilter as Filter } from "~/lib/archived-search";
import { archivedQuery } from "~/lib/host-queries";
import type { Space } from "~/lib/in-space";
import { MESSAGES } from "~/lib/messages";
import { formatCount } from "~/lib/number-format";

function ArchivedBody({
  archived,
  labels,
  automations,
  folds,
  onFold,
  query,
  show,
  onShow,
  space,
}: {
  archived: Archived;
  labels: LabelsByTask;
  automations: ArchivedAutomations;
  folds: ArchivedFolds;
  onFold: (automationId: string, folded: boolean) => void;
  query: string;
  show: Filter;
  onShow: (show: Filter) => void;
  space: Space;
}) {
  const here = useConversationsHere();
  const restore = useRestore();
  const restoreConversation = useRestoreArchivedConversation();
  const rowRestore: RowRestore = {
    blockReason: useAnyAgentLaunchBlock(),
    underWay: [...useTasksBeingRestored(), ...useSessionsBeingRestored()],
    onRestore: (row) => {
      if (row.kind === "task") {
        restore({ kind: "task", taskId: row.task.id, title: row.task.title });
        return;
      }
      if (row.kind === "conversation") {
        restoreConversation(row.conversation);
        return;
      }
      const { session } = row;
      restore(
        sessionRestoreTarget(
          { id: session.taskId, title: session.taskTitle },
          session,
        ),
      );
    },
    onRestoreRun: ({ id, title }) => {
      restore({ kind: "task", taskId: id, title });
    },
  };
  const rows = archivedRows(archived, {
    query,
    show,
    automations,
    folds,
    labels,
  });
  const searched = automations.search === query.trim();
  const [openAt] = useState(() =>
    keptArchivedOffset(space, { aq: query, show }),
  );
  return (
    <>
      {archivedCount(archived, automations) > 0 && (
        <ArchivedFilter show={show} onShow={onShow} />
      )}
      {rows.length === 0 ? (
        searched && <ArchivedEmpty query={query} filtered={show !== "all"} />
      ) : (
        <ArchivedList
          rows={rows}
          here={here}
          restore={rowRestore}
          openAt={openAt}
          onFold={onFold}
          onScrolled={(offset) => {
            rememberArchivedPlace(space, {
              search: { aq: query, show },
              offset,
            });
          }}
        />
      )}
    </>
  );
}

function ArchivedPage({ space }: { space: Space }) {
  const { aq: query, show } = useSearch({ from: "/_app/archived/" });
  const deferredQuery = useDeferredValue(query);
  const navigate = useNavigate();
  const archived = useQuery(archivedQuery(space));
  const { automations, failed } = useArchivedAutomations(deferredQuery.trim());
  const data = automations === null ? null : (archived.data ?? null);
  const [folds, setFolds] = useState(() => keptArchivedFolds(space));

  useEffect(() => {
    rememberArchivedFolds(space, folds);
  }, [space, folds]);

  useEffect(() => {
    const search = { aq: query, show };
    rememberArchivedPlace(space, {
      search,
      offset: keptArchivedOffset(space, search),
    });
  }, [space, query, show]);

  const labels = useLabelsByTask();

  useEffect(
    () => (data === null ? undefined : prepareWhenIdle(data, labels)),
    [data, labels],
  );

  return (
    <main
      aria-label="Archived"
      className="flex h-full min-w-0 flex-1 flex-col bg-background"
    >
      <HeaderPortal slot="title">
        <HeaderTitle tone="current">Archived</HeaderTitle>
        {data !== null && automations !== null && (
          <span className="text-count-muted tabular-nums">
            {formatCount(archivedCount(data, automations))}
          </span>
        )}
      </HeaderPortal>
      <HeaderPortal slot="actions">
        <ArchivedSearch
          query={query}
          onChange={(aq) => {
            setFolds(withNothingClosed);
            void navigate({
              to: "/archived",
              search: (search) => ({ ...search, aq }),
              replace: true,
            });
          }}
        />
      </HeaderPortal>
      {data !== null && automations !== null ? (
        <ArchivedBody
          archived={data}
          labels={labels}
          query={deferredQuery}
          show={show}
          automations={automations}
          space={space}
          folds={folds}
          onFold={(automationId, folded) => {
            setFolds((known) =>
              withFold(known, {
                automationId,
                folded,
                shown: {
                  automations: automations.automations,
                  search: automations.search,
                  alone: show === "automations",
                },
              }),
            );
          }}
          onShow={(next) => {
            setFolds(withNothingClosed);
            void navigate({
              to: "/archived",
              search: (search) => ({ ...search, show: next }),
              replace: true,
            });
          }}
        />
      ) : archived.isError || failed ? (
        <div className="px-4 py-3">
          <ErrorLine
            id="archived-error"
            text={MESSAGES["ARCHIVED.NOT_LOADED"].text}
          />
        </div>
      ) : (
        <LoadingIndicator />
      )}
    </main>
  );
}

export function ArchivedContainer() {
  const space = useShownSpace();
  if (space.isPending) {
    return <LoadingIndicator />;
  }
  return <ArchivedPage key={space.current ?? ""} space={space.current} />;
}
