import { type ReactNode, useState } from "react";

import { PageSection } from "~/components/app-shell/page";
import { ErrorLine } from "~/components/error-line";
import { Button } from "~/components/ui/button";
import { Card } from "~/components/ui/card";
import { Field, FieldLabel } from "~/components/ui/field";
import { Input } from "~/components/ui/input";
import { useConfirm } from "~/hooks/use-confirm";

export type ConnectValues = { server: string; email: string; password: string };

export type ConnectError = {
  field: "server" | "email" | "password" | "credentials" | "form";
  text: string;
  offline: boolean;
};

type ConnectFormProps = {
  onConnect: (values: ConnectValues) => void;
  pending: boolean;
  error: ConnectError | null;
  failedBefore: boolean;
  announcement: ReactNode;
};

const SERVER_ERROR_ID = "connect-server-error";
const CREDENTIALS_ERROR_ID = "connect-credentials-error";
const FORM_ERROR_ID = "connect-form-error";

type CredentialFieldProps = {
  id: string;
  label: string;
  type: "email" | "password";
  autoComplete: string;
  placeholder: string;
  value: string;
  onChange: (value: string) => void;
  error: ConnectError | null;
  credentials: ConnectError | null;
};

function CredentialField({
  id,
  label,
  type,
  autoComplete,
  placeholder,
  value,
  onChange,
  error,
  credentials,
}: CredentialFieldProps) {
  const errorId = `${id}-error`;
  const credentialsId = credentials === null ? undefined : CREDENTIALS_ERROR_ID;
  return (
    <Field>
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      <Input
        id={id}
        type={type}
        autoComplete={autoComplete}
        placeholder={placeholder}
        aria-invalid={credentials !== null || error !== null || undefined}
        aria-describedby={error === null ? credentialsId : errorId}
        value={value}
        onChange={(event) => {
          onChange(event.target.value);
        }}
      />
      {error !== null && (
        <ErrorLine id={errorId} text={error.text} offline={error.offline} />
      )}
    </Field>
  );
}

export function ConnectForm({
  onConnect,
  pending,
  error,
  failedBefore,
  announcement,
}: ConnectFormProps) {
  const [server, setServer] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const serverError = error?.field === "server" ? error : null;
  const credentialsError = error?.field === "credentials" ? error : null;
  const emailError = error?.field === "email" ? error : null;
  const passwordError = error?.field === "password" ? error : null;
  const formError = error?.field === "form" ? error : null;
  const connect = (): void => {
    onConnect({ server, email, password });
  };

  useConfirm(connect, !pending);

  return (
    <PageSection title="Connect with an existing account">
      <Card size="list">
        <form
          aria-label="Connect with an existing account"
          className="flex flex-col gap-3 p-4"
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
            connect();
          }}
        >
          <Field>
            <FieldLabel htmlFor="connect-server">Server</FieldLabel>
            <Input
              id="connect-server"
              type="url"
              autoComplete="url"
              placeholder="https://verdikt.your-company.com"
              aria-invalid={serverError !== null || undefined}
              aria-describedby={
                serverError === null ? undefined : SERVER_ERROR_ID
              }
              value={server}
              onChange={(event) => {
                setServer(event.target.value);
              }}
            />
            {serverError !== null && (
              <ErrorLine
                id={SERVER_ERROR_ID}
                text={serverError.text}
                offline={serverError.offline}
              />
            )}
          </Field>
          <div className="flex flex-col gap-1.5">
            <div className="grid gap-3 sm:grid-cols-2">
              <CredentialField
                id="connect-email"
                label="Email"
                type="email"
                autoComplete="email"
                placeholder="you@your-company.com"
                value={email}
                onChange={setEmail}
                error={emailError}
                credentials={credentialsError}
              />
              <CredentialField
                id="connect-password"
                label="Password"
                type="password"
                autoComplete="current-password"
                placeholder="••••••••"
                value={password}
                onChange={setPassword}
                error={passwordError}
                credentials={credentialsError}
              />
            </div>
            {credentialsError !== null && (
              <ErrorLine
                id={CREDENTIALS_ERROR_ID}
                text={credentialsError.text}
                offline={credentialsError.offline}
              />
            )}
          </div>
          {announcement}
          {formError !== null && (
            <ErrorLine
              id={FORM_ERROR_ID}
              text={formError.text}
              offline={formError.offline}
            />
          )}
          <div className="flex items-center justify-end gap-3">
            <span className="text-note-muted">
              Disconnect brings you back to solo at any time.
            </span>
            <Button type="submit" size="sm" disabled={pending}>
              {failedBefore ? "Try again" : "Connect"}
            </Button>
          </div>
        </form>
      </Card>
      <p className="mt-3 text-note-muted">
        Invited? Open the invitation link instead: it creates your password.
      </p>
    </PageSection>
  );
}
