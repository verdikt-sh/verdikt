import type { Comment } from "@repo/sdk";
import { Ellipsis, Pencil, Trash2 } from "lucide-react";
import { useRef, useState } from "react";

import { MemberAvatar } from "~/components/member-avatar";
import { Button } from "~/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "~/components/ui/dropdown-menu";
import { CommentBody } from "~/features/comments/components/comment-body";
import { CommentField } from "~/features/comments/components/thread/comment-field";
import { useCommentViewActions } from "~/hooks/use-comment-view";
import { formatAge } from "~/lib/age";

type CommentRowProps = {
  docKey: string;
  comment: Comment;
  expanded: boolean;
  now: Date;
  mine: boolean;
  onEdit: (body: string) => void;
  onAskDelete: (commentId: string, opener: HTMLElement | null) => void;
};

type MenuProps = {
  onEdit: () => void;
  onAskDelete: (opener: HTMLElement | null) => void;
};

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

export function CommentRow({
  docKey,
  comment,
  expanded,
  now,
  mine,
  onEdit,
  onAskDelete,
}: CommentRowProps) {
  const field = `edit:${comment.id}`;
  const { keepText, textOf } = useCommentViewActions();
  const [editing, setEditing] = useState(() => textOf(docKey, field) !== "");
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
    <div className="group/comment px-0.5">
      <div className="flex h-6 items-center gap-2">
        <MemberAvatar name={comment.author.name} size="sm" />
        <span className="min-w-0 truncate text-row font-medium">
          {comment.author.name}
        </span>
        <span className="shrink-0 text-detail-muted tabular-nums">
          {formatAge(new Date(comment.createdAt), now)}
          {comment.editedAt === null ? null : " · edited"}
        </span>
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
        <p
          className={`mt-0.5 pl-7 text-body whitespace-pre-wrap ${expanded ? "" : "line-clamp-3"}`}
        >
          <CommentBody body={comment.body} links={expanded} />
        </p>
      )}
    </div>
  );
}
