import type { Comment } from "@repo/sdk";
import { Ellipsis, Pencil, Trash2 } from "lucide-react";
import { useRef, useState } from "react";

import { MemberAvatar } from "~/components/member-avatar";
import { ShowMore } from "~/components/show-more";
import { Button } from "~/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "~/components/ui/dropdown-menu";
import { CommentAuthor } from "~/features/comments/components/comment-author";
import { CommentBody } from "~/features/comments/components/comment-body";
import { CommentField } from "~/features/comments/components/thread/comment-field";
import { usePointedComment } from "~/features/comments/hooks/use-pointed-comment";
import { useCommentViewActions } from "~/hooks/use-comment-view";
import { useFold } from "~/hooks/use-fold";
import { formatAge } from "~/lib/age";
import { cn } from "~/lib/cn";

type CommentRowProps = {
  docKey: string;
  comment: Comment;
  expanded: boolean;
  now: Date;
  mine: boolean;
  mark?: React.ReactNode;
  onEdit: (body: string) => void;
  onAskDelete: (commentId: string, opener: HTMLElement | null) => void;
};

type MenuProps = {
  onEdit: () => void;
  onAskDelete: (opener: HTMLElement | null) => void;
};

const COMMENT_TEXT = "mt-0.5 pl-7 text-body wrap-anywhere whitespace-pre-wrap";

const FADE_LAST_LINES =
  "[mask-image:linear-gradient(to_bottom,black_calc(100%-1.5lh),transparent)]";

function CommentMenu({ onEdit, onAskDelete }: MenuProps) {
  const editing = useRef(false);
  const trigger = useRef<HTMLButtonElement>(null);
  return (
    <DropdownMenu modal={false}>
      <span className="ml-auto flex opacity-0 transition-opacity group-hover/comment:opacity-100 focus-within:opacity-100 has-aria-expanded:opacity-100">
        <DropdownMenuTrigger asChild>
          <Button
            ref={trigger}
            variant="ghost-muted"
            size="icon-xs"
            aria-label="Comment actions"
          >
            <Ellipsis aria-hidden="true" />
          </Button>
        </DropdownMenuTrigger>
      </span>
      <DropdownMenuContent
        align="end"
        size="compact"
        onCloseAutoFocus={(event) => {
          if (!editing.current) return;
          editing.current = false;
          event.preventDefault();
        }}
      >
        <DropdownMenuItem
          onSelect={() => {
            editing.current = true;
            onEdit();
          }}
        >
          <Pencil aria-hidden="true" />
          Edit
        </DropdownMenuItem>
        <DropdownMenuItem
          variant="destructive"
          onSelect={() => {
            onAskDelete(trigger.current);
          }}
        >
          <Trash2 aria-hidden="true" />
          Delete
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function FoldableText({ body }: { body: string }) {
  const { setElement, unfolded, overflows, toggle } = useFold();
  const folded = overflows && !unfolded;
  return (
    <>
      <p
        ref={setElement}
        className={`${COMMENT_TEXT} ${unfolded ? "" : "max-h-[6lh] overflow-hidden"} ${folded ? FADE_LAST_LINES : ""}`}
      >
        <CommentBody body={body} links />
      </p>
      {overflows ? (
        <div className="pl-5.5">
          <ShowMore unfolded={unfolded} onToggle={toggle} />
        </div>
      ) : null}
    </>
  );
}

function CommentText({ body, expanded }: { body: string; expanded: boolean }) {
  if (expanded) return <FoldableText body={body} />;
  return (
    <p className={`${COMMENT_TEXT} line-clamp-3`}>
      <CommentBody body={body} />
    </p>
  );
}

export function CommentRow({
  docKey,
  comment,
  expanded,
  now,
  mine,
  mark,
  onEdit,
  onAskDelete,
}: CommentRowProps) {
  const field = `edit:${comment.id}`;
  const { keepText, textOf } = useCommentViewActions();
  const [editing, setEditing] = useState(() => textOf(docKey, field) !== "");
  const { ref, pointed } = usePointedComment(docKey, comment.id);
  if (comment.deleted) {
    return (
      <p className="px-0.5 py-1 text-body-muted italic">Comment deleted</p>
    );
  }
  const stopEditing = () => {
    keepText({ key: docKey, field, text: "" });
    setEditing(false);
  };
  const open = editing && expanded;
  return (
    <div
      ref={ref}
      data-pointed={pointed || undefined}
      className={cn(
        "group/comment rounded-md px-0.5 transition-colors duration-500 motion-reduce:transition-none",
        pointed && "bg-warning/12",
      )}
    >
      <div className="flex h-6 items-center gap-2">
        <MemberAvatar name={comment.author.name} size="sm" />
        <CommentAuthor comment={comment} className="text-row font-medium" />
        <span className="shrink-0 text-detail-muted tabular-nums">
          {formatAge(new Date(comment.createdAt), now)}
          {comment.editedAt === null ? null : " · edited"}
        </span>
        {mark}
        {mine && expanded && !editing ? (
          <CommentMenu
            onEdit={() => {
              keepText({ key: docKey, field, text: comment.body });
              setEditing(true);
            }}
            onAskDelete={(opener) => {
              onAskDelete(comment.id, opener);
            }}
          />
        ) : null}
      </div>
      {open ? (
        <div className="mt-1.5 pl-7">
          <CommentField
            docKey={docKey}
            field={field}
            label="Edit comment"
            placeholder="Edit comment…"
            submit="Save"
            focusOnMount
            onSubmit={(body) => {
              if (body !== comment.body) onEdit(body);
              stopEditing();
            }}
            onCancel={stopEditing}
          />
        </div>
      ) : (
        <CommentText body={comment.body} expanded={expanded} />
      )}
    </div>
  );
}
