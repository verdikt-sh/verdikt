import {
  type AgentComments,
  commentsForAgent,
} from "~/features/comments/lib/comments-for-agent";
import { writeClipboard } from "~/lib/clipboard";
import { notify, notifyFailure } from "~/lib/notify";

export async function copyForAgent(comments: AgentComments): Promise<void> {
  const copied = await writeClipboard({
    text: commentsForAgent(comments),
    html: null,
  });
  if (copied) {
    notify("COMMENTS.COPIED");
  } else {
    notifyFailure(null, "COMMENTS.NOT_COPIED");
  }
}
