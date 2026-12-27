import type { ArchivedDocument, ArchivedTaskView } from "@repo/sdk/archive";
import { Link } from "@tanstack/react-router";
import { useState } from "react";

import { useArchivedDocuments } from "~/api/archive.queries";
import { PageSection } from "~/components/app-shell/page";
import { LoadingIndicator } from "~/components/loading-indicator";
import {
  DocumentFrame,
  DocumentKindIcon,
  DocumentThumbnail,
} from "~/components/ui/document-thumbnail";
import { VirtualList } from "~/components/virtual-list";
import { useCardColumns } from "~/features/task-view/hooks/use-card-columns";
import {
  GRID_GAP,
  GRID_OVERSCAN,
  GRID_ROW_HEIGHT,
  toDocumentRows,
} from "~/features/task-view/lib/document-rows";
import { useOrganisationName } from "~/hooks/use-organisation-name";
import { archivedDocumentLink } from "~/lib/archived-link";
import { formatCount } from "~/lib/format";
import { messageText } from "~/lib/message-text";
import { MESSAGES } from "~/lib/messages";
import { pathInTaskFolder } from "~/lib/task-folder";

type TaskShown = Pick<ArchivedTaskView, "id" | "title" | "orgId">;

function pathOf({ path }: ArchivedDocument): string {
  return path;
}

function DocumentCard({
  task,
  document,
  opens,
}: {
  task: TaskShown;
  document: ArchivedDocument;
  opens: boolean;
}) {
  const { path, kind, title, excerpt, initialPrompt } = document;
  const card = (
    <DocumentFrame layout="card">
      <DocumentThumbnail
        kind={kind}
        title={initialPrompt ? task.title : title}
        excerpt={excerpt}
      />
      <div className="flex h-11 shrink-0 items-center gap-2.5 px-3">
        <DocumentKindIcon kind={kind} size="card" />
        <span className="flex min-w-0 flex-1 items-center gap-2">
          <span className="truncate text-item-title">
            {pathInTaskFolder(path) ?? path}
          </span>
          {initialPrompt && (
            <span className="shrink-0 text-detail-muted">initial prompt</span>
          )}
        </span>
      </div>
    </DocumentFrame>
  );
  return opens ? (
    <Link
      {...archivedDocumentLink(task.id, path)}
      className="block h-full rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-ring/60"
    >
      {card}
    </Link>
  ) : (
    card
  );
}

function DocumentCards({
  task,
  documents,
  opens,
  scrollParent,
}: {
  task: TaskShown;
  documents: readonly ArchivedDocument[];
  opens: boolean;
  scrollParent: HTMLElement | null;
}) {
  const [grid, setGrid] = useState<HTMLElement | null>(null);
  const columns = useCardColumns(grid);
  return (
    <div ref={setGrid}>
      <VirtualList
        role="list"
        aria-label="Documents"
        rows={toDocumentRows(documents, { view: "grid", columns, pathOf })}
        rowKey={({ key }) => key}
        rowHeight={() => GRID_ROW_HEIGHT}
        overscan={GRID_OVERSCAN}
        keepMounted={[]}
        keepVisible={null}
        scrollParent={scrollParent}
        renderRow={(row) => (
          <div
            className="grid h-full grid-cols-(--grid-columns) gap-(--grid-gap) pb-(--grid-gap)"
            style={{
              "--grid-columns": `repeat(${columns}, minmax(0, 1fr))`,
              "--grid-gap": `${GRID_GAP}px`,
            }}
          >
            {row.documents.map(({ document, position }) => (
              <div
                key={document.path}
                role="listitem"
                aria-posinset={position}
                aria-setsize={documents.length}
                className="h-full"
              >
                <DocumentCard task={task} document={document} opens={opens} />
              </div>
            ))}
          </div>
        )}
      />
    </div>
  );
}

export function ArchivedDocuments({
  task,
  scrollParent,
}: {
  task: TaskShown;
  scrollParent: HTMLElement | null;
}) {
  const organisation = useOrganisationName(task.orgId);
  const read = useArchivedDocuments(task.id);
  const documents = read.data?.documents ?? null;
  const opens = read.data?.place !== "unreachable";
  if (documents?.length === 0) return null;
  return (
    <PageSection
      title="Documents"
      titleRole="heading"
      description={
        documents !== null ? (
          <span className="text-count-muted">
            {formatCount(documents.length)}
          </span>
        ) : undefined
      }
    >
      {documents === null ? (
        read.isError ? (
          <p className="text-row-muted">
            {MESSAGES["ARCHIVED.DOCUMENTS_NOT_LOADED"].text}
          </p>
        ) : (
          <LoadingIndicator />
        )
      ) : (
        <>
          {!opens && (
            <p className="mb-3 text-row-muted">
              {messageText("ARCHIVED.DOCUMENTS_UNREACHABLE", { organisation })}
            </p>
          )}
          <DocumentCards
            task={task}
            documents={documents}
            opens={opens}
            scrollParent={scrollParent}
          />
        </>
      )}
    </PageSection>
  );
}
