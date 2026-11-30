import {
  type AgentComments,
  commentsForAgent,
} from "~/features/comments/lib/comments-for-agent";
import { writeClipboard } from "~/lib/clipboard";
import { notify } from "~/lib/notify";

export async function copyForAgent(comments: AgentComments): Promise<void> {
  const copied = await writeClipboard({
    text: commentsForAgent(comments),
    html: null,
  });
  notify(copied ? "COMMENTS.COPIED" : "COMMENTS.NOT_COPIED");
}
