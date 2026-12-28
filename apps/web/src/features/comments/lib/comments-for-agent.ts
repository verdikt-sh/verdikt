import type { Comment, CommentThread } from "@repo/sdk";
import { authorLine } from "@repo/sdk/author-line";

import { firstNameOf } from "~/lib/member-document";
import { neutralisePasteControls } from "~/lib/paste-controls";

export type AgentComments = {
  path: string;
  threads: readonly CommentThread[];
  outdated: ReadonlySet<string>;
};

const CHANGED = "(this passage has changed since the comment)";

function lines(text: string): string[] {
  return text.replaceAll(/\r\n?/gu, "\n").split("\n");
}

function agentFacingName({ author, writtenWith }: Comment): string {
  return authorLine({
    author: { ...author, name: firstNameOf(author.name) },
    writtenWith,
  });
}

function threadText(
  thread: CommentThread,
  outdated: ReadonlySet<string>,
): string {
  const named = thread.comments.length > 1;
  const quote = lines(thread.anchor.exact).map((line) => `> ${line}`);
  const changed = outdated.has(thread.id) ? [CHANGED] : [];
  const comments = thread.comments
    .filter((comment) => !comment.deleted)
    .map((comment) => {
      const body = lines(comment.body).join("\n");
      return named ? `${agentFacingName(comment)}: ${body}` : body;
    });
  return `${[...quote, ...changed].join("\n")}\n${comments.join("\n")}`;
}

export function commentsForAgent({
  path,
  threads,
  outdated,
}: AgentComments): string {
  const count =
    threads.length === 1 ? "A comment" : `${threads.length} comments`;
  const blocks = threads.map((thread) => threadText(thread, outdated));
  return neutralisePasteControls(
    `${count} on ${path}:\n\n${blocks.join("\n\n")}\n`,
  );
}
