import { type ReactNode, useState } from "react";

import { ErrorLine } from "~/components/error-line";
import { Button } from "~/components/ui/button";
import { FieldLine, FormFoot } from "~/features/settings/components/field-line";
import {
  SettingGroup,
  SettingNote,
} from "~/features/settings/components/setting-group";
import { useConfirm } from "~/hooks/use-confirm";
import { MESSAGES } from "~/lib/messages";

export type ConnectValues = { server: string; email: string; password: string };

export type ConnectError = {
  field: "server" | "email" | "password" | "credentials" | "form";
  text: ReactNode;
  offline: boolean;
};

type ConnectFormProps = {
  onConnect: (values: ConnectValues) => void;
  pending: boolean;
  error: ConnectError | null;
  failedBefore: boolean;
};

const FORM_ERROR_ID = "connect-form-error";
const PASSWORD_ID = "connect-password";

export function ConnectForm({
  onConnect,
  pending,
  error,
  failedBefore,
}: ConnectFormProps) {
  const [server, setServer] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const errorOn = (...fields: ConnectError["field"][]): ConnectError | null =>
    error !== null && fields.includes(error.field) ? error : null;
  const formError = errorOn("form");
  const connect = (): void => {
    onConnect({ server, email, password });
  };

  useConfirm(connect, !pending);

  return (
    <SettingGroup title="Sign in" note="with an account you already have">
      <form
        aria-label="Connect with an existing account"
        className="divide-y divide-border/60"
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          connect();
        }}
      >
        <FieldLine
          id="connect-server"
          label="Server"
          type="url"
          autoComplete="url"
          placeholder="https://verdikt.your-company.com"
          value={server}
          onChange={setServer}
          error={errorOn("server")}
        />
        <FieldLine
          id="connect-email"
          label="Email"
          type="email"
          autoComplete="email"
          placeholder="you@your-company.com"
          value={email}
          onChange={setEmail}
          error={errorOn("email")}
          refusedBy={
            errorOn("credentials") === null ? undefined : `${PASSWORD_ID}-error`
          }
        />
        <FieldLine
          id={PASSWORD_ID}
          label="Password"
          type="password"
          autoComplete="current-password"
          value={password}
          onChange={setPassword}
          error={errorOn("password", "credentials")}
        />
        <SettingNote>
          {MESSAGES["CONNECT.COPIES_CONVERSATIONS"].text}
        </SettingNote>
        <FormFoot
          note={
            formError === null ? (
              "Disconnect at any time: your tasks come back to Personal."
            ) : (
              <ErrorLine
                id={FORM_ERROR_ID}
                text={formError.text}
                offline={formError.offline}
              />
            )
          }
        >
          <Button type="submit" size="sm" disabled={pending}>
            {failedBefore ? "Try again" : "Connect"}
          </Button>
        </FormFoot>
      </form>
    </SettingGroup>
  );
}
