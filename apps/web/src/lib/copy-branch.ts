import { writeClipboard } from "~/lib/clipboard";
import { notify } from "~/lib/notify";

export async function copyBranch(branch: string): Promise<void> {
  const copied = await writeClipboard({ text: branch, html: null });
  notify(copied ? "TASK.BRANCH_COPIED" : "TASK.BRANCH_NOT_COPIED");
}
