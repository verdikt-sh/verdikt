import type { IssuedAccessLink } from "@repo/sdk";
import { useEffect, useEffectEvent, useRef } from "react";

import { useRevokeAccessLink } from "~/api/server.mutations";
import { notifyFixedFailure } from "~/lib/notify";

type IssuedLink = {
  keep: () => void;
  release: () => void;
};

type IssuedLinkOptions = {
  orgId: string;
  issue: () => Promise<IssuedAccessLink>;
  onRefused: (error: unknown) => void;
};

export function useIssuedLink({
  orgId,
  issue,
  onRefused,
}: IssuedLinkOptions): IssuedLink {
  const revoke = useRevokeAccessLink();
  const issuing = useRef<Promise<IssuedAccessLink> | null>(null);
  const kept = useRef(false);
  const closed = useRef(false);

  const withdraw = (pending: Promise<IssuedAccessLink>): void => {
    pending.then(
      (link) =>
        revoke
          .mutateAsync({ orgId, linkId: link.id })
          .catch((error: unknown) => {
            notifyFixedFailure(error, "ACCESS_LINK.NOT_REVOKED");
          }),
      () => undefined,
    );
  };

  const open = useEffectEvent(() => {
    const pending = issue();
    issuing.current = pending;
    closed.current = false;
    pending.catch(onRefused);
    return () => {
      closed.current = true;
      if (!kept.current) {
        withdraw(pending);
      }
    };
  });
  useEffect(() => open(), []);

  return {
    keep: () => {
      kept.current = true;
    },
    release: () => {
      kept.current = false;
      if (closed.current && issuing.current !== null) {
        withdraw(issuing.current);
      }
    },
  };
}
