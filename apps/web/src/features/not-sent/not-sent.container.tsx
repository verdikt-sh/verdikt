import { Check, Laptop } from "lucide-react";
import type { ReactNode } from "react";

import { useSyncStatus } from "~/api/sync.queries";
import { useRetriesOfUnsent, useRetryUnsent } from "~/api/unsent.mutations";
import { useUnsentItems } from "~/api/unsent.queries";
import { HeaderPortal } from "~/components/app-shell/header-slot";
import { HeaderTitle } from "~/components/app-shell/page";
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
import { useShownSyncing } from "~/hooks/use-shown-syncing";
import { notifyFailure } from "~/lib/notify";
import { formatCount } from "~/lib/number-format";
import { notSentTotal } from "~/lib/unsent-item";
import { UNSENT_TEXTS } from "~/lib/unsent-messages";

function NothingFailed({ sending }: { sending: boolean }) {
  return (
    <Stage>
      <Empty
        frame="none"
        icon={
          sending ? (
            <UploadingSpinner className="size-4" />
          ) : (
            <Check aria-hidden="true" className="size-4" />
          )
        }
        title={sending ? "Sending…" : "Everything is sent"}
      >
        A change your team could not receive shows here, with the reason.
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
  const total = notSentTotal(notSent);
  const sending = useShownSyncing(
    useSyncStatus(({ state }) => state !== "synced").data === true,
  );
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

  let body: ReactNode = null;
  if (orgId === null) {
    body = <PersonalStaysHere />;
  } else if (items === null) {
    body = failed ? <Unread onReadAgain={readAgain} /> : <LoadingIndicator />;
  } else if (items.length > 0) {
    body = <NotSentList groups={notSentGroups(items)} />;
  } else if (total === 0 && !notSent.trouble) {
    body = <NothingFailed sending={sending} />;
  }

  return (
    <main
      aria-label={UNSENT_TEXTS.mark}
      tabIndex={-1}
      className="flex h-full min-w-0 flex-1 flex-col bg-background outline-none"
    >
      <HeaderPortal slot="title">
        <HeaderTitle tone="current">{UNSENT_TEXTS.mark}</HeaderTitle>
        {total > 0 && (
          <span className="text-count-muted tabular-nums">
            {formatCount(total)}
          </span>
        )}
      </HeaderPortal>
      <HeaderPortal slot="actions">
        {retryable.length > 1 && !notSent.offline && !notSent.trouble && (
          <RetryButton busy={retrying} onClick={retryAll}>
            Retry all
          </RetryButton>
        )}
      </HeaderPortal>
      <NotSentNotice notSent={notSent} retrying={retrying} onRetry={retryAll} />
      {body}
    </main>
  );
}
