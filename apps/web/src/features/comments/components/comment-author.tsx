import type { Comment } from "@repo/sdk";
import { viaText } from "@repo/sdk/author-line";

type CommentAuthorProps = {
  comment: Pick<Comment, "author" | "writtenWith"> | undefined;
  className: string;
};

export function CommentAuthor({ comment, className }: CommentAuthorProps) {
  const writtenWith = comment?.writtenWith ?? null;
  return (
    <span className="flex min-w-0">
      <span className={`truncate ${className}`}>
        {comment?.author.name ?? "Someone"}
      </span>
      {writtenWith === null ? null : (
        <span className={`shrink-0 whitespace-pre ${className}`}>
          {viaText(writtenWith)}
        </span>
      )}
    </span>
  );
}
