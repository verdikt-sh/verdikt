import {
  type AgentComments,
  commentsForAgent,
} from "~/features/comments/lib/comments-for-agent";
import { notify } from "~/lib/notify";

export async function copyForAgent(comments: AgentComments): Promise<void> {
  const copied = await navigator.clipboard
    .writeText(commentsForAgent(comments))
    .then(
      () => true,
      () => false,
    );
  notify(copied ? "COMMENTS.COPIED" : "COMMENTS.NOT_COPIED");
}
