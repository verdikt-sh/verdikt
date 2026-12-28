import { Check, Laptop } from "lucide-react";
import type { ReactNode } from "react";

import { useSyncStatus } from "~/api/sync.queries";
import { useRetriesOfUnsent, useRetryUnsent } from "~/api/unsent.mutations";
import { useUnsentItems } from "~/api/unsent.queries";
import { Page, PageHeader } from "~/components/app-shell/page";
import { LoadingIndicator } from "~/components/loading-indicator";
import { RetryButton } from "~/components/retry-button";
import { Button } from "~/components/ui/button";
import { Empty } from "~/components/ui/empty";
import { Stage } from "~/components/ui/stage";
import { UploadingSpinner } from "~/components/uploading-spinner";
import { NotSentList } from "~/features/not-sent/components/not-sent-list";
import { NotSentNotice } from "~/features/not-sent/components/not-sent-notice";
import { notSentGroups } from "~/features/not-sent/lib/not-sent-groups";
import { useCurrentConnection } from "~/hooks/use-current-connection";
import { useNotSent } from "~/hooks/use-not-sent";
import { useShownOffline } from "~/hooks/use-shown-offline";
import { useShownSyncing } from "~/hooks/use-shown-syncing";
import { notifyFailure } from "~/lib/notify";
import { formatNotReached, notSentTotal } from "~/lib/unsent-item";
import { UNSENT_TEXTS } from "~/lib/unsent-messages";

type Quiet = "sending" | "offline" | "paused" | "sent";

const QUIET: Record<Quiet, { title: string; said: string }> = {
  sending: {
    title: "Sending…",
    said: "A change your team could not receive shows here, with the reason.",
  },
  offline: {
    title: "Nothing waits to be sent",
    said: "The server is out of reach. What you change now leaves when it is back.",
  },
  paused: {
    title: "Nothing waits to be sent",
    said: "Sync is paused until this app and the server match. What you change now leaves then.",
  },
  sent: {
    title: "Everything is sent",
    said: "A change your team could not receive shows here, with the reason.",
  },
};

function useQuiet(): Quiet | null {
  const state = useSyncStatus((status) => status.state).data ?? null;
  const { offline, justLost } = useShownOffline();
  const sending = useShownSyncing(
    state === "syncing" || state === "uploading" || justLost,
  );
  if (offline) {
    return "offline";
  }
  if (sending) {
    return "sending";
  }
  if (state === "paused") {
    return "paused";
  }
  return state === "synced" ? "sent" : null;
}

function NothingFailed({ quiet }: { quiet: Quiet }) {
  const { title, said } = QUIET[quiet];
  return (
    <Stage>
      <Empty
        frame="none"
        icon={
          quiet === "sending" ? (
            <UploadingSpinner className="size-4" />
          ) : (
            <Check aria-hidden="true" className="size-4" />
          )
        }
        title={title}
      >
        {said}
      </Empty>
    </Stage>
  );
}

function Unread({ onReadAgain }: { onReadAgain: () => void }) {
  return (
    <Stage>
      <div
        role="alert"
        className="flex flex-col items-center gap-3 text-row-muted"
      >
        {UNSENT_TEXTS.unread}
        <Button variant="outline" size="sm" onClick={onReadAgain}>
          Read again
        </Button>
      </div>
    </Stage>
  );
}

function PersonalStaysHere() {
  return (
    <Stage>
      <Empty
        frame="none"
        icon={<Laptop aria-hidden="true" className="size-4" />}
        title="Personal stays on this device"
      >
        Show an organization to see what its server has not received.
      </Empty>
    </Stage>
  );
}

export function NotSentContainer() {
  const { orgId } = useCurrentConnection();
  const notSent = useNotSent();
  const { items, failed, readAgain } = useUnsentItems();
  const retry = useRetryUnsent();
  const { retrying } = useRetriesOfUnsent()(null);
  const total = notSent === null ? 0 : notSentTotal(notSent);
  const quiet = useQuiet();
  const retryable = (items ?? []).filter((item) => item.retryable);
  const retryAll = (): void => {
    if (!retrying) {
      retry.mutate(null, {
        onError: (error) => {
          notifyFailure(error, "UNEXPECTED");
        },
      });
    }
  };

  const listed = items !== null && items.length > 0;

  let body: ReactNode = null;
  if (orgId === null) {
    body = <PersonalStaysHere />;
  } else if (items === null || notSent === null) {
    body = failed ? <Unread onReadAgain={readAgain} /> : <LoadingIndicator />;
  } else if (items.length > 0) {
    body = <NotSentList groups={notSentGroups(items)} />;
  } else if (total === 0 && !notSent.trouble) {
    body =
      quiet === null ? <LoadingIndicator /> : <NothingFailed quiet={quiet} />;
  }

  return (
    <Page height={listed ? "content" : "fill"}>
      <div className="flex items-start justify-between gap-4">
        <PageHeader
          title={UNSENT_TEXTS.mark}
          description={
            notSent !== null && notSent.count > 0
              ? `${formatNotReached(notSent.count)}.`
              : undefined
          }
        />
        {retryable.length > 1 &&
          notSent?.offline === false &&
          !notSent.trouble && (
            <RetryButton busy={retrying} onClick={retryAll}>
              Retry all
            </RetryButton>
          )}
      </div>
      {notSent !== null && (
        <NotSentNotice
          notSent={notSent}
          retrying={retrying}
          onRetry={retryAll}
        />
      )}
      {body}
    </Page>
  );
}
