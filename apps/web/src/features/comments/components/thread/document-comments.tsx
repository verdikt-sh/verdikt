import "~/features/comments/components/thread/thread.css";
import type { CommentAuthor } from "@repo/sdk";
import { createPortal } from "react-dom";

import { useCommentWrites } from "~/api/comment.mutations";
import { useCommentAuthor, useCommentThreads } from "~/api/comment.queries";
import {
  type CommentSurface,
  useCommentSurface,
} from "~/components/app-shell/comment-surface";
import { MenuPortal } from "~/features/comments/components/menu/menu-portal";
import { DraftComposer } from "~/features/comments/components/thread/draft-composer";
import { OutdatedSection } from "~/features/comments/components/thread/outdated-section";
import {
  type CommentWrites,
  useThreadCard,
} from "~/features/comments/hooks/use-thread-card";
import { useCommentDraft, useSelectedThread } from "~/hooks/use-comment-view";
import {
  outdatedThreads,
  threadsOfLine,
  threadsOfUnit,
} from "~/lib/comment-threads";

type SurfaceProps = { surface: CommentSurface; writes: CommentWrites };

function inlineWidthOf(view: CommentSurface["view"]): string {
  return view === "rendered" ? "max-w-md" : "";
}

function UnderComposer({
  surface,
  author,
  writes,
}: SurfaceProps & { author: CommentAuthor }) {
  if (surface.under === null) return null;
  return createPortal(
    <div className={`py-2 ${inlineWidthOf(surface.view)}`}>
      <DraftComposer surface={surface} author={author} writes={writes} />
    </div>,
    surface.under,
  );
}

function UnitThreads({ surface, writes }: SurfaceProps) {
  const threads = useCommentThreads(surface.taskId, surface.path);
  const selected = useSelectedThread(surface.key);
  const card = useThreadCard({ surface, writes });
  if (surface.under === null || surface.placed === null || selected === null) {
    return null;
  }
  const pick = surface.view === "source" ? threadsOfLine : threadsOfUnit;
  const shown = pick({ threads, placed: surface.placed, selected });
  if (shown.length === 0) return null;
  return createPortal(
    <div className={`flex flex-col gap-2 py-2 ${inlineWidthOf(surface.view)}`}>
      {shown.map((thread) => card({ thread, outdated: false }))}
    </div>,
    surface.under,
  );
}

function OutdatedThreads({ surface, writes }: SurfaceProps) {
  const threads = useCommentThreads(surface.taskId, surface.path);
  const card = useThreadCard({ surface, writes });
  if (surface.end === null || surface.placed === null) return null;
  return createPortal(
    <OutdatedSection
      threads={outdatedThreads({ threads, placed: surface.placed })}
    >
      {(thread) => card({ thread, outdated: true })}
    </OutdatedSection>,
    surface.end,
  );
}

function SurfaceComments({ surface }: { surface: CommentSurface }) {
  const draft = useCommentDraft(surface.key);
  const drafting = draft !== null && surface.view === "rendered";
  const author = useCommentAuthor();
  const writes = useCommentWrites(surface.taskId, surface.path);
  return (
    <>
      {drafting ? null : <UnitThreads surface={surface} writes={writes} />}
      {drafting && author !== null ? (
        <UnderComposer surface={surface} author={author} writes={writes} />
      ) : null}
      <OutdatedThreads surface={surface} writes={writes} />
      <MenuPortal surface={surface} writes={writes} />
    </>
  );
}

export function DocumentComments() {
  const surface = useCommentSurface();
  return surface === null ? null : <SurfaceComments surface={surface} />;
}
