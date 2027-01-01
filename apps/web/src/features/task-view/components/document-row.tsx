import { TabLink } from "~/components/app-shell/tab-link";
import { StayText } from "~/components/stay-text";
import { DocumentKindIcon } from "~/components/ui/document-thumbnail";
import { VersionMark } from "~/components/version-mark";
import { NotSentBadge } from "~/features/task-view/components/not-sent-badge";
import { NotSharedBadge } from "~/features/task-view/components/not-shared-badge";
import { OpenCommentCount } from "~/features/task-view/components/open-comment-count";
import type { DocumentStay } from "~/lib/document-stay";
import type { VersionedDocument } from "~/lib/document-versions";

type DocumentRowProps = {
  document: VersionedDocument;
  title: string;
  age: string;
  position: number;
  count: number;
  openComments: number;
  unreadComments: number;
  notShared: string | null;
  notSent: string | null;
  stay: DocumentStay | null;
};

export function DocumentRow({
  document,
  title,
  age,
  position,
  count,
  openComments,
  unreadComments,
  notShared,
  notSent,
  stay,
}: DocumentRowProps) {
  const { kind, excerpt, initialPrompt } = document.front.document;
  return (
    <div
      role="listitem"
      aria-posinset={position}
      aria-setsize={count}
      className={`h-full ${position === 1 ? "" : "border-t"}`}
    >
      <TabLink
        path={document.front.path}
        className="flex h-full items-center gap-3 px-3.5 outline-none hover:bg-muted/50 focus-visible:ring-2 focus-visible:ring-ring/60 focus-visible:ring-inset"
      >
        <DocumentKindIcon kind={kind} size="row" />
        <div className="min-w-0 flex-1">
          <div className="flex items-baseline gap-2">
            <span className="truncate text-item-title">{title}</span>
            <span className="shrink-0 font-mono text-detail-muted">
              {document.name}
            </span>
            {initialPrompt && (
              <span className="shrink-0 text-detail-muted">
                · initial prompt
              </span>
            )}
            <VersionMark document={document} />
          </div>
          <div className="truncate text-row-muted">
            {stay !== null && (
              <>
                <StayText stay={stay} />
                {excerpt !== "" && " · "}
              </>
            )}
            {excerpt}
          </div>
        </div>
        <NotSharedBadge text={notShared} />
        <NotSentBadge text={notShared === null ? notSent : null} />
        <OpenCommentCount count={openComments} unread={unreadComments} />
        {stay !== null && (
          <span className="shrink-0 text-detail-muted tabular-nums">
            {stay.size}
          </span>
        )}
        <span className="shrink-0 text-detail-muted">{age}</span>
      </TabLink>
    </div>
  );
}
