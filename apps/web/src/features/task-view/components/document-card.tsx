import type { Document } from "@repo/sdk";

import { TabLink } from "~/components/app-shell/tab-link";
import {
  DocumentFrame,
  DocumentKindIcon,
  DocumentThumbnail,
} from "~/components/ui/document-thumbnail";
import { NotSharedBadge } from "~/features/task-view/components/not-shared-badge";
import { OpenCommentCount } from "~/features/task-view/components/open-comment-count";

type DocumentCardProps = {
  document: Document;
  path: string;
  title: string;
  age: string;
  position: number;
  count: number;
  openComments: number;
  unreadComments: number;
  notShared: string | null;
};

export function DocumentCard({
  document,
  path,
  title,
  age,
  position,
  count,
  openComments,
  unreadComments,
  notShared,
}: DocumentCardProps) {
  return (
    <div
      role="listitem"
      aria-posinset={position}
      aria-setsize={count}
      className="h-full"
    >
      <TabLink
        path={path}
        className="block h-full rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-ring/60"
      >
        <DocumentFrame layout="card">
          <DocumentThumbnail
            kind={document.kind}
            title={title}
            excerpt={document.excerpt}
          />
          <div className="flex h-11 shrink-0 items-center gap-2.5 px-3">
            <DocumentKindIcon kind={document.kind} size="card" />
            <span className="flex min-w-0 flex-1 items-baseline gap-2">
              <span className="truncate text-item-title">{document.name}</span>
              {document.initialPrompt && (
                <span className="shrink-0 text-detail-muted">
                  initial prompt
                </span>
              )}
            </span>
            <NotSharedBadge text={notShared} />
            <OpenCommentCount count={openComments} unread={unreadComments} />
            <span className="shrink-0 text-detail-muted">{age}</span>
          </div>
        </DocumentFrame>
      </TabLink>
    </div>
  );
}
