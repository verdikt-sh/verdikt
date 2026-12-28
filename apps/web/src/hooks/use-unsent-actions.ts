import type { ServerConnection, UnsentItem } from "@repo/sdk";

import {
  type RetryOfUnsent,
  useDismissUnsent,
  useRetriesOfUnsent,
  useRetryUnsent,
  useUnsentText,
} from "~/api/unsent.mutations";
import { useCopied } from "~/hooks/use-copied";
import { useShownUnreachable } from "~/hooks/use-shown-unreachable";
import { writeClipboard } from "~/lib/clipboard";
import { notifyFailure } from "~/lib/notify";
import { unsentMark, unsentSubject } from "~/lib/unsent-item";
import { unsentReasonText } from "~/lib/unsent-messages";

export type UnsentCopy = {
  label: string;
  copied: boolean;
  onCopy: () => void;
};

export type UnsentMainAction = {
  label: "Retry" | "Dismiss";
  busy: boolean;
  onClick: () => void;
};

export type UnsentActions = Pick<RetryOfUnsent, "triedAgain"> & {
  mark: string;
  subject: string;
  reason: string;
  main: UnsentMainAction;
  copy: UnsentCopy | null;
};

function failed(error: unknown): void {
  notifyFailure(error, "UNEXPECTED");
}

export function useUnsentReason(
  connection: ServerConnection | null,
): (item: UnsentItem) => string {
  const offline = useShownUnreachable(connection?.link ?? null);
  const server = connection?.server.host ?? "The server";
  return (item) => unsentReasonText(item, { server, offline });
}

export function useUnsentActions(
  item: UnsentItem,
  connection: ServerConnection,
): UnsentActions {
  const { orgId } = connection;
  const { id } = item;
  const reasonOf = useUnsentReason(connection);
  const retry = useRetryUnsent();
  const { retrying, triedAgain } = useRetriesOfUnsent()({ orgId, id });
  const dismiss = useDismissUnsent();
  const text = useUnsentText();
  const { copied, markCopied } = useCopied();
  const copy = async (): Promise<void> => {
    const read = await text.mutateAsync({ orgId, id });
    if (read !== null && (await writeClipboard({ text: read, html: null }))) {
      markCopied();
      return;
    }
    notifyFailure(null, "SYNC.TEXT_NOT_COPIED");
  };
  return {
    reason: reasonOf(item),
    mark: unsentMark(item),
    subject: unsentSubject(item),
    triedAgain,
    main: item.retryable
      ? {
          label: "Retry",
          busy: retrying,
          onClick: () => {
            if (!retrying) {
              retry.mutate({ orgId, ids: [id] }, { onError: failed });
            }
          },
        }
      : {
          label: "Dismiss",
          busy: dismiss.isPending,
          onClick: () => {
            if (!dismiss.isPending) {
              dismiss.mutate({ orgId, id }, { onError: failed });
            }
          },
        },
    copy: item.copies
      ? {
          label: item.kind === "task" ? "Copy title" : "Copy text",
          copied,
          onCopy: () => {
            copy().catch(failed);
          },
        }
      : null,
  };
}
