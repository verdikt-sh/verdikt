import type { Member, ServerConnection } from "@repo/sdk";
import { exceptionCodeOf } from "@repo/sdk/electron-client";
import type { ExceptionCode } from "@repo/sdk/exception-codes";
import { useEffect, useEffectEvent } from "react";

import { useRefreshMembers } from "~/api/server.queries";
import { useCurrentConnection } from "~/hooks/use-current-connection";
import { useServerCheck } from "~/hooks/use-server-check";
import type { MessageValues } from "~/lib/messages";
import { notify } from "~/lib/notify";

type Ending = Extract<
  ExceptionCode,
  "SERVER.SESSION_ENDED" | "SERVER.NOT_ALLOWED" | "SERVER.MEMBER_GONE"
>;

type MemberRefusal = {
  settle: (error: unknown, member?: Member) => boolean;
  listFailed: boolean;
};

const ENDINGS: ReadonlySet<ExceptionCode> = new Set<Ending>([
  "SERVER.SESSION_ENDED",
  "SERVER.NOT_ALLOWED",
  "SERVER.MEMBER_GONE",
]);

function isEnding(code: ExceptionCode | null): code is Ending {
  return code !== null && ENDINGS.has(code);
}

export function memberValuesOf(
  connection: ServerConnection,
  member?: Member,
): MessageValues {
  return {
    server: connection.server.host,
    organisation: connection.organisation.name,
    ...(member === undefined ? {} : { name: member.name }),
  };
}

export function useMemberRefusal(listError: unknown): MemberRefusal {
  const { connection } = useCurrentConnection();
  const { check } = useServerCheck(false);
  const refreshMembers = useRefreshMembers();

  const settle = (error: unknown, member?: Member): boolean => {
    const code = exceptionCodeOf(error);
    if (!isEnding(code)) {
      return false;
    }
    if (code === "SERVER.SESSION_ENDED" || connection === null) {
      return true;
    }
    notify(code, memberValuesOf(connection, member));
    if (code === "SERVER.NOT_ALLOWED") {
      check();
    } else {
      refreshMembers();
    }
    return true;
  };

  const onListError = useEffectEvent((error: unknown) => {
    if (error !== null) {
      settle(error);
    }
  });
  useEffect(() => {
    onListError(listError);
  }, [listError]);

  return {
    settle,
    listFailed: listError !== null && !isEnding(exceptionCodeOf(listError)),
  };
}
