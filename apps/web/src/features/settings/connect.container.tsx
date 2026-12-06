import { exceptionCodeOf } from "@repo/sdk/electron-client";
import { useState } from "react";

import { useConnect } from "~/api/server.mutations";
import {
  type ConnectError,
  ConnectForm,
  type ConnectValues,
} from "~/features/settings/components/connect-form";
import { type MessageCode, messageOf } from "~/lib/messages";

type Attempt = { error: ConnectError | null; failed: boolean };

type ConnectContainerProps = {
  onConnected?: () => void;
};

const SCHEME = /^[a-z][a-z0-9+.-]*:\/\//iu;

const FIELD_OF: Partial<Record<MessageCode, ConnectError["field"]>> = {
  "CONNECT.UNREACHABLE": "server",
  "SERVER.ADDRESS_INVALID": "server",
  "SERVER.APP_TOO_OLD": "server",
  "SERVER.TOO_OLD": "server",
  "SERVER.SIGN_IN_REFUSED": "credentials",
};

function hostOf(server: string): string {
  const typed = server.trim();
  return (
    URL.parse(SCHEME.test(typed) ? typed : `https://${typed}`)?.host ?? typed
  );
}

function codeOfFailure(error: unknown): MessageCode {
  const code = exceptionCodeOf(error);
  if (code === "SERVER.UNREACHABLE") {
    return "CONNECT.UNREACHABLE";
  }
  return code ?? "UNEXPECTED";
}

function codeOfEmpty({
  server,
  email,
  password,
}: ConnectValues): MessageCode | null {
  if (server.trim() === "") {
    return "SERVER.ADDRESS_INVALID";
  }
  return email.trim() === "" || password === ""
    ? "SERVER.SIGN_IN_REFUSED"
    : null;
}

function errorOf(code: MessageCode, server: string): ConnectError {
  return {
    field: FIELD_OF[code] ?? "form",
    text: messageOf(code, { server: hostOf(server) }).text,
    offline: code === "CONNECT.UNREACHABLE",
  };
}

export function ConnectContainer({ onConnected }: ConnectContainerProps) {
  const connect = useConnect();
  const [attempt, setAttempt] = useState<Attempt>({
    error: null,
    failed: false,
  });
  return (
    <ConnectForm
      pending={connect.isPending}
      error={attempt.error}
      failedBefore={attempt.failed}
      onConnect={(values) => {
        const empty = codeOfEmpty(values);
        if (empty !== null) {
          setAttempt(({ failed }) => ({
            error: errorOf(empty, values.server),
            failed,
          }));
          return;
        }
        setAttempt(({ failed }) => ({ error: null, failed }));
        connect.mutate(values, {
          onSuccess: () => {
            onConnected?.();
          },
          onError: (error) => {
            setAttempt({
              error: errorOf(codeOfFailure(error), values.server),
              failed: true,
            });
          },
        });
      }}
    />
  );
}
