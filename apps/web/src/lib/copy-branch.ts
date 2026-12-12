import { writeClipboard } from "~/lib/clipboard";
import { notify, notifyFailure } from "~/lib/notify";

export async function copyBranch(branch: string): Promise<void> {
  const copied = await writeClipboard({ text: branch, html: null });
  if (copied) {
    notify("TASK.BRANCH_COPIED");
  } else {
    notifyFailure(null, "TASK.BRANCH_NOT_COPIED");
  }
}
