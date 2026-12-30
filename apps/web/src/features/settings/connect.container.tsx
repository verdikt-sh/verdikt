import { accountEmailSchema } from "@repo/sdk/server";
import { useState } from "react";

import { useConnect } from "~/api/server.mutations";
import { useKnownConnections } from "~/api/server.queries";
import {
  type ConnectError,
  ConnectForm,
  type ConnectValues,
} from "~/features/settings/components/connect-form";
import { useOtherMemberRefusal } from "~/hooks/use-other-member-refusal";
import { failureCodeOf, type MessageCode, messageOf } from "~/lib/messages";

type Failure =
  | { kind: "unfit"; code: MessageCode; server: string }
  | { kind: "refused"; error: unknown; server: string };

type Attempt = {
  failure: Failure | null;
  failed: boolean;
};

type ConnectContainerProps = {
  onConnected?: (orgId: string) => void;
};

const SCHEME = /^[a-z][a-z0-9+.-]*:\/\//iu;

const FIELD_OF: Partial<Record<MessageCode, ConnectError["field"]>> = {
  "CONNECT.UNREACHABLE": "server",
  "SERVER.ADDRESS_INVALID": "server",
  "SERVER.APP_TOO_OLD": "server",
  "SERVER.TOO_OLD": "server",
  "SERVER.SIGN_IN_REFUSED": "credentials",
  "SERVER.EMAIL_REQUIRED": "email",
  "SERVER.EMAIL_INVALID": "email",
  "CONNECT.PASSWORD_REQUIRED": "password",
};

function hostOf(server: string): string {
  const typed = server.trim();
  return (
    URL.parse(SCHEME.test(typed) ? typed : `https://${typed}`)?.host ?? typed
  );
}

function codeOfUnfit({
  server,
  email,
  password,
}: ConnectValues): MessageCode | null {
  if (server.trim() === "") {
    return "SERVER.ADDRESS_INVALID";
  }
  if (email === "") {
    return "SERVER.EMAIL_REQUIRED";
  }
  if (!accountEmailSchema.safeParse(email).success) {
    return "SERVER.EMAIL_INVALID";
  }
  return password === "" ? "CONNECT.PASSWORD_REQUIRED" : null;
}

function errorOf(failure: Failure | null): ConnectError | null {
  if (failure === null) {
    return null;
  }
  const code =
    failure.kind === "unfit" ? failure.code : failureCodeOf(failure.error);
  const { server } = failure;
  return {
    field: FIELD_OF[code] ?? "form",
    text: messageOf(code, { server: hostOf(server) }).text,
    offline: code === "CONNECT.UNREACHABLE",
  };
}

export function ConnectContainer({ onConnected }: ConnectContainerProps) {
  const connect = useConnect();
  const { connections } = useKnownConnections();
  const [attempt, setAttempt] = useState<Attempt>({
    failure: null,
    failed: false,
  });
  const failure = attempt.failure;
  const refusal = useOtherMemberRefusal({
    error: failure?.kind === "refused" ? failure.error : null,
    connections,
    wording: "SERVER.OTHER_MEMBER",
    onRemoved: () => {
      setAttempt(({ failed }) => ({ failure: null, failed }));
    },
  });
  return (
    <>
      {refusal.dialog}
      <ConnectForm
        pending={connect.isPending}
        error={refusal.line ?? errorOf(failure)}
        failedBefore={attempt.failed}
        onConnect={(typed) => {
          const values = { ...typed, email: typed.email.trim() };
          const unfit = codeOfUnfit(values);
          if (unfit !== null) {
            setAttempt(({ failed }) => ({
              failure: { kind: "unfit", code: unfit, server: values.server },
              failed,
            }));
            return;
          }
          setAttempt(({ failed }) => ({ failure: null, failed }));
          connect.mutate(values, {
            onSuccess: ({ orgId }) => {
              onConnected?.(orgId);
            },
            onError: (error) => {
              setAttempt({
                failure: { kind: "refused", error, server: values.server },
                failed: true,
              });
            },
            onSettled: () => {
              connect.reset();
            },
          });
        }}
      />
    </>
  );
}
