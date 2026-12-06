import type { Comment } from "@repo/sdk";
import { ChevronDown, ChevronUp, Ellipsis, Pencil, Trash2 } from "lucide-react";
import { useLayoutEffect, useRef, useState } from "react";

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
  const paragraph = useRef<HTMLParagraphElement>(null);
  const [unfolded, setUnfolded] = useState(false);
  const [overflows, setOverflows] = useState(false);
  useLayoutEffect(() => {
    const element = paragraph.current;
    if (element === null || unfolded) return;
    const measure = () => {
      setOverflows(element.scrollHeight > element.clientHeight);
    };
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const resizes = new ResizeObserver(measure);
    resizes.observe(element);
    return () => {
      resizes.disconnect();
    };
  }, [unfolded]);
  const folded = overflows && !unfolded;
  return (
    <>
      <p
        ref={paragraph}
        className={`${COMMENT_TEXT} ${unfolded ? "" : "max-h-[6lh] overflow-hidden"} ${folded ? FADE_LAST_LINES : ""}`}
      >
        <CommentBody body={body} links />
      </p>
      {overflows ? (
        <div className="pl-5.5">
          <Button
            variant="ghost-muted"
            size="xs"
            onClick={() => {
              setUnfolded(!unfolded);
            }}
          >
            {unfolded ? (
              <ChevronUp aria-hidden="true" data-icon="inline-start" />
            ) : (
              <ChevronDown aria-hidden="true" data-icon="inline-start" />
            )}
            {unfolded ? "Show less" : "Show more"}
          </Button>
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
        <CommentText body={comment.body} expanded={expanded} />
      )}
    </div>
  );
}
