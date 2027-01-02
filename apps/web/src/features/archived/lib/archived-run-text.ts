import type { ArchivedRun } from "@repo/sdk";

import { formatCount, formatCounted } from "~/lib/format";
import { messageText } from "~/lib/message-text";

const DOCUMENT = { one: "document", other: "documents" };

export function archivedRunText({
  occurrence: { status, failedStep },
  documentCount,
}: ArchivedRun): string {
  switch (status) {
    case "done":
      return documentCount === null || documentCount === 0
        ? messageText("RUN.DONE")
        : `${messageText("RUN.DONE")} · ${formatCounted(documentCount, DOCUMENT)}`;
    case "failed":
      return failedStep === null
        ? messageText("RUN.FAILED")
        : messageText("RUN.FAILED_AT", {
            step: formatCount(failedStep.number),
          });
    case "canceled":
      return messageText("RUN.CANCELED");
    case "queued":
    case "starting":
    case "held":
    case "missed":
    case "skipped":
    case "working":
    case "waiting":
    case "interrupted":
      return messageText("RUN.NOT_FINISHED");
  }
}
