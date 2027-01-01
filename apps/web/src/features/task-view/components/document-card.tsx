import { TabLink } from "~/components/app-shell/tab-link";
import { StayText } from "~/components/stay-text";
import {
  DocumentFrame,
  DocumentKindIcon,
  DocumentThumbnail,
} from "~/components/ui/document-thumbnail";
import { VersionMark } from "~/components/version-mark";
import { NotSentBadge } from "~/features/task-view/components/not-sent-badge";
import { NotSharedBadge } from "~/features/task-view/components/not-shared-badge";
import { OpenCommentCount } from "~/features/task-view/components/open-comment-count";
import type { DocumentStay } from "~/lib/document-stay";
import type { VersionedDocument } from "~/lib/document-versions";

type DocumentCardProps = {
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

export function DocumentCard({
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
}: DocumentCardProps) {
  const { kind, excerpt, initialPrompt } = document.front.document;
  return (
    <div
      role="listitem"
      aria-posinset={position}
      aria-setsize={count}
      className="h-full"
    >
      <TabLink
        path={document.front.path}
        className="block h-full rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-ring/60"
      >
        <DocumentFrame layout="card">
          <DocumentThumbnail kind={kind} title={title} excerpt={excerpt} />
          <div className="flex h-11 shrink-0 items-center gap-2.5 px-3">
            <DocumentKindIcon kind={kind} size="card" />
            <span className="flex min-w-0 flex-1 flex-col">
              <span className="flex min-w-0 items-center gap-2">
                <span className="truncate text-item-title">
                  {document.name}
                </span>
                {initialPrompt && (
                  <span className="shrink-0 text-detail-muted">
                    initial prompt
                  </span>
                )}
                <VersionMark document={document} />
              </span>
              {stay !== null && (
                <span className="truncate text-detail-muted tabular-nums">
                  <StayText stay={stay} /> · {stay.size}
                </span>
              )}
            </span>
            <NotSharedBadge text={notShared} />
            <NotSentBadge text={notShared === null ? notSent : null} />
            <OpenCommentCount count={openComments} unread={unreadComments} />
            <span className="shrink-0 text-detail-muted">{age}</span>
          </div>
        </DocumentFrame>
      </TabLink>
    </div>
  );
}
