import type { ArchivedList as Archived } from "@repo/sdk";
import { useQuery } from "@tanstack/react-query";
import { useNavigate, useSearch } from "@tanstack/react-router";
import { useDeferredValue, useEffect, useState } from "react";

import { useConversationsHere } from "~/api/archive.queries";
import { useAgentLaunchBlock } from "~/api/claude-code.queries";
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
import { sessionRestoreTarget, useRestore } from "~/hooks/use-restore";
import { useRestoreFlowConversation } from "~/hooks/use-restore-flow-conversation";
import {
  keptArchivedOffset,
  rememberArchivedPlace,
} from "~/lib/archived-place";
import type { ArchivedFilter as Filter } from "~/lib/archived-search";
import { archivedQuery } from "~/lib/host-queries";
import { MESSAGES } from "~/lib/messages";
import { formatCount } from "~/lib/number-format";

function ArchivedBody({
  archived,
  query,
  show,
  onShow,
}: {
  archived: Archived;
  query: string;
  show: Filter;
  onShow: (show: Filter) => void;
}) {
  const here = useConversationsHere();
  const restore = useRestore();
  const restoreConversation = useRestoreFlowConversation();
  const rowRestore: RowRestore = {
    blockReason: useAgentLaunchBlock(),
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
  };
  const rows = archivedRows(archived, { query, show });
  const [openAt] = useState(() => keptArchivedOffset({ aq: query, show }));
  return (
    <>
      {archivedCount(archived) > 0 && (
        <ArchivedFilter show={show} onShow={onShow} />
      )}
      {rows.length === 0 ? (
        <ArchivedEmpty query={query} filtered={show !== "all"} />
      ) : (
        <ArchivedList
          rows={rows}
          here={here}
          restore={rowRestore}
          openAt={openAt}
          onScrolled={(offset) => {
            rememberArchivedPlace({ search: { aq: query, show }, offset });
          }}
        />
      )}
    </>
  );
}

export function ArchivedContainer() {
  const { aq: query, show } = useSearch({ from: "/_app/archived/" });
  const deferredQuery = useDeferredValue(query);
  const navigate = useNavigate();
  const archived = useQuery(archivedQuery());
  const data = archived.data ?? null;

  useEffect(() => {
    const search = { aq: query, show };
    rememberArchivedPlace({ search, offset: keptArchivedOffset(search) });
  }, [query, show]);

  useEffect(() => (data === null ? undefined : prepareWhenIdle(data)), [data]);

  return (
    <main
      aria-label="Archived"
      className="flex h-full min-w-0 flex-1 flex-col bg-background"
    >
      <HeaderPortal slot="title">
        <HeaderTitle tone="current">Archived</HeaderTitle>
        {data !== null && (
          <span className="text-count-muted tabular-nums">
            {formatCount(archivedCount(data))}
          </span>
        )}
      </HeaderPortal>
      <HeaderPortal slot="actions">
        <ArchivedSearch
          query={query}
          onChange={(aq) => {
            void navigate({
              to: "/archived",
              search: (search) => ({ ...search, aq }),
              replace: true,
            });
          }}
        />
      </HeaderPortal>
      {data !== null ? (
        <ArchivedBody
          archived={data}
          query={deferredQuery}
          show={show}
          onShow={(next) => {
            void navigate({
              to: "/archived",
              search: (search) => ({ ...search, show: next }),
              replace: true,
            });
          }}
        />
      ) : archived.isError ? (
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
