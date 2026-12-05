import type { CommentAuthor } from "@repo/sdk";
import { X } from "lucide-react";

import { MemberAvatar } from "~/components/member-avatar";
import { Button } from "~/components/ui/button";
import { Card, CardContent } from "~/components/ui/card";
import { CommentField } from "~/features/comments/components/thread/comment-field";
import { NEW_COMMENT_FIELD } from "~/hooks/use-comment-view";

type ComposerProps = {
  docKey: string;
  author: CommentAuthor;
  quote: string;
  onSubmit: (body: string) => void;
  onCancel: () => void;
};

export function Composer({
  docKey,
  author,
  quote,
  onSubmit,
  onCancel,
}: ComposerProps) {
  return (
    <Card size="sm" role="group" aria-label="New comment">
      <CardContent className="flex flex-col gap-2">
        <div className="flex items-center gap-2 px-0.5">
          <MemberAvatar name={author.name} size="sm" />
          <span className="min-w-0 truncate text-row font-medium">
            {author.name}
          </span>
          <Button
            className="ml-auto"
            variant="ghost-muted"
            size="icon-xs"
            aria-label="Close"
            onClick={onCancel}
          >
            <X aria-hidden="true" />
          </Button>
        </div>
        <p className="mx-0.5 line-clamp-2 border-l-2 border-(--comment-highlight-active) pl-2 text-body-muted">
          {quote}
        </p>
        <CommentField
          docKey={docKey}
          field={NEW_COMMENT_FIELD}
          label="Comment"
          placeholder="Add a comment…"
          submit="Comment"
          focusOnMount
          cancelButton={false}
          onSubmit={onSubmit}
          onCancel={onCancel}
        />
      </CardContent>
    </Card>
  );
}
