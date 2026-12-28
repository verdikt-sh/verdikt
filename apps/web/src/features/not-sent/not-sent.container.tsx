import { Check } from "lucide-react";
import type { ReactNode } from "react";

import { useSyncStatus } from "~/api/sync.queries";
import { useRetriesOfUnsent, useRetryUnsent } from "~/api/unsent.mutations";
import { useSyncUnsent, useUnsentEverywhere } from "~/api/unsent.queries";
import { HeaderPortal } from "~/components/app-shell/header-slot";
import { HeaderTitle } from "~/components/app-shell/page";
import { LoadingIndicator } from "~/components/loading-indicator";
import { RetryButton } from "~/components/retry-button";
import { Button } from "~/components/ui/button";
import { Empty } from "~/components/ui/empty";
import { Stage } from "~/components/ui/stage";
import { NotSentList } from "~/features/not-sent/components/not-sent-list";
import { NotSentNotice } from "~/features/not-sent/components/not-sent-notice";
import { notSentGroups } from "~/features/not-sent/lib/not-sent-groups";
import { useCurrentConnection } from "~/hooks/use-current-connection";
import { useShownUnreachable } from "~/hooks/use-shown-unreachable";
import { notifyFailure } from "~/lib/notify";
import { formatCount } from "~/lib/number-format";
import { waitingHere } from "~/lib/sync-counts";
import { UNSENT_TEXTS } from "~/lib/unsent-messages";

function useRetryAll() {
  const retry = useRetryUnsent();
  const retriesOf = useRetriesOfUnsent();
  const retrying = (orgId: string): boolean =>
    retriesOf({ orgId, id: null }).retrying;
  return {
    retrying,
    retryAll: (orgIds: readonly string[]) => {
      for (const orgId of orgIds.filter((each) => !retrying(each))) {
        retry.mutateAsync({ orgId, ids: null }).catch((error: unknown) => {
          notifyFailure(error, "UNEXPECTED");
        });
      }
    },
  };
}

function EverythingSent() {
  return (
    <Stage>
      <Empty
        frame="none"
        icon={<Check aria-hidden="true" className="size-4" />}
        title="Everything is sent"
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

export function NotSentContainer() {
  const { organisations, count, failed, readAgain } = useUnsentEverywhere();
  const { count: here, trouble } = useSyncUnsent();
  const waiting = useSyncStatus(waitingHere).data ?? 0;
  const { orgId, connection } = useCurrentConnection();
  const offline = useShownUnreachable(connection?.link ?? null);
  const { retrying, retryAll } = useRetryAll();
  const told = orgId !== null && (trouble || waiting > here);
  const retryable = (organisations ?? [])
    .filter(({ connection: { link } }) => link !== "unreachable")
    .flatMap(({ connection: { orgId: of }, items }) =>
      items.filter((item) => item.retryable).map(() => of),
    );
  const toRetry = [...new Set(retryable)];

  let body: ReactNode = null;
  if (organisations === null) {
    body = failed ? <Unread onReadAgain={readAgain} /> : <LoadingIndicator />;
  } else if (organisations.some(({ items }) => items.length > 0)) {
    body = (
      <NotSentList
        groups={notSentGroups(organisations)}
        namesOrganisations={organisations.length > 1}
      />
    );
  } else if (!told) {
    body = <EverythingSent />;
  }

  return (
    <main
      aria-label={UNSENT_TEXTS.mark}
      tabIndex={-1}
      className="flex h-full min-w-0 flex-1 flex-col bg-background outline-none"
    >
      <HeaderPortal slot="title">
        <HeaderTitle tone="current">{UNSENT_TEXTS.mark}</HeaderTitle>
        {count > 0 && (
          <span className="text-count-muted tabular-nums">
            {formatCount(count)}
          </span>
        )}
      </HeaderPortal>
      <HeaderPortal slot="actions">
        {retryable.length > 1 && (
          <RetryButton
            busy={toRetry.some(retrying)}
            onClick={() => {
              retryAll(toRetry);
            }}
          >
            Retry all
          </RetryButton>
        )}
      </HeaderPortal>
      {told && (
        <NotSentNotice
          unsent={{ count: here, waiting, trouble, offline }}
          retrying={retrying(orgId)}
          onRetry={() => {
            retryAll([orgId]);
          }}
        />
      )}
      {body}
    </main>
  );
}
