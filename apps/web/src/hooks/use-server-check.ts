import type { ServerConnection } from "@repo/sdk";
import { exceptionCodeOf } from "@repo/sdk/electron-client";
import { useEffect, useEffectEvent, useState } from "react";

import { useCheckServer } from "~/api/server.mutations";
import { notify } from "~/lib/notify";

const noticedErrors = new WeakSet<object>();
const noticedConnections = new WeakSet<ServerConnection>();

export function noticeSessionEnded(
  error: unknown,
  connection: ServerConnection | null,
): void {
  if (
    connection === null ||
    typeof error !== "object" ||
    error === null ||
    exceptionCodeOf(error) !== "SERVER.SESSION_ENDED" ||
    noticedErrors.has(error) ||
    noticedConnections.has(connection)
  ) {
    return;
  }
  noticedErrors.add(error);
  noticedConnections.add(connection);
  notify("SERVER.SESSION_ENDED", {
    organisation: connection.organisation.name,
  });
}

export function useServerCheck(
  connection: ServerConnection | null,
  showsChecking: boolean,
): {
  check: () => void;
  checking: boolean;
} {
  const { check, checking } = useCheckServer(showsChecking);
  return {
    checking,
    check: () => {
      if (connection === null) {
        return;
      }
      check(connection.orgId, {
        onError: (error) => {
          noticeSessionEnded(error, connection);
        },
      });
    },
  };
}

export function useSessionEndedNotice(
  connection: ServerConnection | null,
  error: unknown,
): void {
  const [lastConnection, setLastConnection] = useState(connection);

  if (connection !== null && connection !== lastConnection) {
    setLastConnection(connection);
  }

  const notice = useEffectEvent((failure: unknown) => {
    noticeSessionEnded(failure, connection ?? lastConnection);
  });

  useEffect(() => {
    notice(error);
  }, [error]);
}
