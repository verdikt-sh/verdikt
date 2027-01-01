import { Link } from "@tanstack/react-router";
import { LayoutGrid, List } from "lucide-react";
import { useState } from "react";

import { PageSection } from "~/components/app-shell/page";
import { LoadingIndicator } from "~/components/loading-indicator";
import { DocumentFrame } from "~/components/ui/document-thumbnail";
import {
  SegmentedControl,
  SegmentedControlItem,
} from "~/components/ui/segmented-control";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "~/components/ui/tooltip";
import { VirtualList } from "~/components/virtual-list";
import { DocumentCard } from "~/features/task-view/components/document-card";
import { DocumentRow } from "~/features/task-view/components/document-row";
import { NoDocuments } from "~/features/task-view/components/no-documents";
import { OpenCommentCount } from "~/features/task-view/components/open-comment-count";
import { useCardColumns } from "~/features/task-view/hooks/use-card-columns";
import {
  type DocumentLayoutRow,
  GRID_GAP,
  GRID_OVERSCAN,
  GRID_ROW_HEIGHT,
  LIST_OVERSCAN,
  LIST_ROW_HEIGHT,
  toDocumentRows,
} from "~/features/task-view/lib/document-rows";
import { formatAge } from "~/lib/age";
import { formatCount } from "~/lib/count";
import type { DocumentStay } from "~/lib/document-stay";
import {
  countOver,
  filesOf,
  shownTitleOf,
  type VersionedDocument,
} from "~/lib/document-versions";
import type { DocumentView } from "~/lib/document-view";
import { writeDocumentView } from "~/lib/document-view-storage";
import { MESSAGES } from "~/lib/messages";
import { pathInTaskFolder } from "~/lib/task-folder";

type LayoutFrom = "/tasks/$taskId/" | "/board/tasks/$taskId";

type DocumentListProps = {
  layoutFrom: LayoutFrom;
  documents: readonly VersionedDocument[] | null;
  failed: boolean;
  view: DocumentView;
  scrollParent: HTMLElement | null;
  taskTitle: string;
  readAt: Date;
  unreadComments: ReadonlyMap<string, number>;
  notShared: ReadonlyMap<string, string>;
  notSent: ReadonlyMap<string, string>;
  stays: ReadonlyMap<string, DocumentStay>;
};

const LAYOUTS = [
  { view: "grid", label: "Grid", Icon: LayoutGrid },
  { view: "list", label: "List", Icon: List },
] as const;

function pathOf({ front }: VersionedDocument): string {
  return front.path;
}

function rowKey(row: DocumentLayoutRow<VersionedDocument>): string {
  return row.key;
}

function LayoutLinks({ from }: { from: LayoutFrom }) {
  return (
    <SegmentedControl aria-label="Layout">
      {LAYOUTS.map(({ view, label, Icon }) => (
        <Tooltip key={view}>
          <TooltipTrigger asChild>
            <SegmentedControlItem asChild>
              <Link
                from={from}
                to="."
                search={(shown) => ({ ...shown, view })}
                replace
                preload={false}
                onClick={() => {
                  writeDocumentView(view);
                }}
                activeOptions={{ exact: true }}
                aria-label={label}
              >
                <Icon aria-hidden="true" className="size-3.5" />
              </Link>
            </SegmentedControlItem>
          </TooltipTrigger>
          <TooltipContent>{label}</TooltipContent>
        </Tooltip>
      ))}
    </SegmentedControl>
  );
}

function openCommentsOf({ front, versions }: VersionedDocument): number {
  return front.document.kind === "markdown"
    ? versions.reduce((total, version) => total + version.openComments, 0)
    : 0;
}

export function DocumentList({
  layoutFrom,
  documents,
  failed,
  view,
  scrollParent,
  taskTitle,
  readAt,
  unreadComments,
  notShared,
  notSent,
  stays,
}: DocumentListProps) {
  const [column, setColumn] = useState<HTMLElement | null>(null);
  const columns = useCardColumns(column);
  const count = documents?.length ?? 0;

  const titleOf = (document: VersionedDocument): string =>
    document.front.document.initialPrompt ? taskTitle : shownTitleOf(document);
  const ageOf = ({ front: { document } }: VersionedDocument): string =>
    formatAge(new Date(document.modifiedAt), readAt);
  const unreadCommentsOf = (document: VersionedDocument): number =>
    document.front.document.kind === "markdown"
      ? countOver(filesOf(document), unreadComments)
      : 0;
  const notSharedOf = ({ front }: VersionedDocument): string | null =>
    notShared.get(pathInTaskFolder(front.path) ?? "") ?? null;
  const openTotal = (documents ?? []).reduce(
    (total, document) => total + openCommentsOf(document),
    0,
  );
  const unreadTotal = (documents ?? []).reduce(
    (total, document) => total + unreadCommentsOf(document),
    0,
  );

  const renderRow = (row: DocumentLayoutRow<VersionedDocument>) =>
    view === "list" ? (
      row.documents.map(({ document, position }) => (
        <DocumentRow
          key={document.front.path}
          document={document}
          title={titleOf(document)}
          age={ageOf(document)}
          position={position}
          count={count}
          openComments={openCommentsOf(document)}
          unreadComments={unreadCommentsOf(document)}
          notShared={notSharedOf(document)}
          notSent={notSent.get(document.front.path) ?? null}
          stay={stays.get(document.front.path) ?? null}
        />
      ))
    ) : (
      <div
        className="grid h-full grid-cols-(--grid-columns) gap-(--grid-gap) pb-(--grid-gap)"
        style={{
          "--grid-columns": `repeat(${columns}, minmax(0, 1fr))`,
          "--grid-gap": `${GRID_GAP}px`,
        }}
      >
        {row.documents.map(({ document, position }) => (
          <DocumentCard
            key={document.front.path}
            document={document}
            title={titleOf(document)}
            age={ageOf(document)}
            position={position}
            count={count}
            openComments={openCommentsOf(document)}
            unreadComments={unreadCommentsOf(document)}
            notShared={notSharedOf(document)}
            notSent={notSent.get(document.front.path) ?? null}
            stay={stays.get(document.front.path) ?? null}
          />
        ))}
      </div>
    );

  const list =
    documents === null || documents.length === 0 ? null : (
      <VirtualList
        rows={toDocumentRows(documents, { view, columns, pathOf })}
        rowKey={rowKey}
        rowHeight={() => (view === "list" ? LIST_ROW_HEIGHT : GRID_ROW_HEIGHT)}
        keepMounted={[]}
        keepVisible={null}
        renderRow={renderRow}
        scrollParent={scrollParent}
        overscan={view === "list" ? LIST_OVERSCAN : GRID_OVERSCAN}
        role="list"
        aria-label="Documents"
      />
    );

  return (
    <PageSection
      title="Documents"
      titleRole="heading"
      description={
        documents === null ? undefined : (
          <span className="flex items-center gap-1.5">
            <span className="text-count-muted">{formatCount(count)}</span>
            {openTotal > 0 || unreadTotal > 0 ? (
              <>
                <span aria-hidden="true" className="text-detail-muted">
                  ·
                </span>
                <OpenCommentCount count={openTotal} unread={unreadTotal} />
              </>
            ) : null}
          </span>
        )
      }
      action={<LayoutLinks from={layoutFrom} />}
    >
      <div ref={setColumn}>
        {failed ? (
          <p className="text-body-muted">
            {MESSAGES["DOCUMENTS.NOT_LOADED"].text}
          </p>
        ) : (
          documents === null && <LoadingIndicator />
        )}
        {documents !== null && documents.length === 0 && <NoDocuments />}
        {list !== null && view === "list" ? (
          <DocumentFrame layout="list">{list}</DocumentFrame>
        ) : (
          list
        )}
      </div>
    </PageSection>
  );
}
