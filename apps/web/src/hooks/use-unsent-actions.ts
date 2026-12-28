import type { UnsentItem } from "@repo/sdk";

import {
  type RetryOfUnsent,
  useDismissUnsent,
  useRetriesOfUnsent,
  useRetryUnsent,
  useUnsentText,
} from "~/api/unsent.mutations";
import { useCopied } from "~/hooks/use-copied";
import { useCurrentConnection } from "~/hooks/use-current-connection";
import { useShownOffline } from "~/hooks/use-shown-offline";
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
  main: UnsentMainAction | null;
  copy: UnsentCopy | null;
};

function failed(error: unknown): void {
  notifyFailure(error, "UNEXPECTED");
}

export function useUnsentReason(): (item: UnsentItem) => string {
  const { connection } = useCurrentConnection();
  const { offline } = useShownOffline();
  const server = connection?.server.host ?? "The server";
  const organisation = connection?.organisation.name ?? "Your organization";
  return (item) => unsentReasonText(item, { server, organisation, offline });
}

export function useUnsentActions(item: UnsentItem): UnsentActions {
  const reasonOf = useUnsentReason();
  const retry = useRetryUnsent();
  const { retrying, triedAgain } = useRetriesOfUnsent()(item.id);
  const dismiss = useDismissUnsent();
  const text = useUnsentText();
  const { copied, markCopied } = useCopied();
  const copy = async (): Promise<void> => {
    const read = await text.mutateAsync(item.id);
    if (read !== null && (await writeClipboard({ text: read, html: null }))) {
      markCopied();
      return;
    }
    notifyFailure(null, "SYNC.TEXT_NOT_COPIED");
  };
  const mainAction = (): UnsentMainAction | null => {
    if (item.retryable) {
      return {
        label: "Retry",
        busy: retrying,
        onClick: () => {
          if (!retrying) {
            retry.mutate([item.id], { onError: failed });
          }
        },
      };
    }
    return item.tooLarge === null
      ? {
          label: "Dismiss",
          busy: dismiss.isPending,
          onClick: () => {
            if (!dismiss.isPending) {
              dismiss.mutate(item.id, { onError: failed });
            }
          },
        }
      : null;
  };
  return {
    reason: reasonOf(item),
    mark: unsentMark(item),
    subject: unsentSubject(item),
    triedAgain,
    main: mainAction(),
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
