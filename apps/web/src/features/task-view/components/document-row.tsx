import type { Document } from "@repo/sdk";

import { TabLink } from "~/components/app-shell/tab-link";
import { DocumentKindIcon } from "~/components/ui/document-thumbnail";
import { NotSharedBadge } from "~/features/task-view/components/not-shared-badge";
import { OpenCommentCount } from "~/features/task-view/components/open-comment-count";

type DocumentRowProps = {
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

export function DocumentRow({
  document,
  path,
  title,
  age,
  position,
  count,
  openComments,
  unreadComments,
  notShared,
}: DocumentRowProps) {
  return (
    <div
      role="listitem"
      aria-posinset={position}
      aria-setsize={count}
      className={`h-full ${position === 1 ? "" : "border-t"}`}
    >
      <TabLink
        path={path}
        className="flex h-full items-center gap-3 px-3.5 outline-none hover:bg-muted/50 focus-visible:ring-2 focus-visible:ring-ring/60 focus-visible:ring-inset"
      >
        <DocumentKindIcon kind={document.kind} size="row" />
        <div className="min-w-0 flex-1">
          <div className="flex items-baseline gap-2">
            <span className="truncate text-item-title">{title}</span>
            <span className="shrink-0 font-mono text-detail-muted">
              {document.name}
            </span>
            {document.initialPrompt && (
              <span className="shrink-0 text-detail-muted">
                · initial prompt
              </span>
            )}
          </div>
          <div className="truncate text-row-muted">{document.excerpt}</div>
        </div>
        <NotSharedBadge text={notShared} />
        <OpenCommentCount count={openComments} unread={unreadComments} />
        <span className="shrink-0 text-detail-muted">{age}</span>
      </TabLink>
    </div>
  );
}
