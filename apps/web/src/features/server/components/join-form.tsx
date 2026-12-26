import { accessLinkPasswordSchema, memberNameSchema } from "@repo/sdk/server";
import { Link } from "@tanstack/react-router";
import { type ReactNode, useEffect, useRef, useState } from "react";

import { PageHeader } from "~/components/app-shell/page";
import { ErrorLine } from "~/components/error-line";
import { ShortcutHint } from "~/components/shortcut-hint";
import { Button } from "~/components/ui/button";
import { Field, FieldLabel } from "~/components/ui/field";
import { Input } from "~/components/ui/input";
import { useConfirm } from "~/hooks/use-confirm";
import { MESSAGES } from "~/lib/messages";

export type JoinValues = {
  email: string | null;
  password: string;
  name: string | null;
};

export type JoinError = {
  field: "email" | "form";
  text: ReactNode;
  offline: boolean;
};

type JoinFormProps = {
  kind: "invitation" | "first-admin" | "reset";
  organisation: string;
  host: string;
  invitedBy: string | null;
  email: string | null;
  suggestedName: string | null;
  pending: boolean;
  error: JoinError | null;
  refused: boolean;
  copiesConversations: boolean;
  onSubmit: (values: JoinValues) => void;
  onNotNow: () => void;
};

type JoinFieldProps = {
  id: string;
  label: string;
  error: ReactNode;
  inputRef?: React.Ref<HTMLInputElement> | undefined;
  type: "email" | "password" | "text";
  autoComplete: string;
  placeholder: string | undefined;
  readOnly?: boolean;
  maxLength?: number | undefined;
  value: string;
  onChange: (value: string) => void;
};

type Problems = {
  email?: string;
  name?: string;
  password?: string;
  confirm?: string;
};

const FORM_ERROR_ID = "join-form-error";

const MIN_PASSWORD = accessLinkPasswordSchema.minLength ?? 0;

function JoinField({
  id,
  label,
  error,
  inputRef,
  onChange,
  ...input
}: JoinFieldProps) {
  const errorId = `${id}-error`;
  return (
    <Field>
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      <Input
        ref={inputRef}
        id={id}
        aria-invalid={error !== undefined || undefined}
        aria-describedby={error === undefined ? undefined : errorId}
        onChange={(event) => {
          onChange(event.target.value);
        }}
        {...input}
      />
      {error !== undefined && <ErrorLine id={errorId} text={error} />}
    </Field>
  );
}

function headerOf({
  kind,
  organisation,
  host,
  invitedBy,
  email,
}: Pick<
  JoinFormProps,
  "kind" | "organisation" | "host" | "invitedBy" | "email"
>): { title: string; description: React.ReactNode } {
  const server = (
    <span className="font-mono text-command leading-5">{host}</span>
  );
  if (kind === "reset") {
    return {
      title: "Choose a new password",
      description: (
        <>
          For {email ?? "your account"} in {organisation} on {server}. Your old
          password no longer works.
        </>
      ),
    };
  }
  const who =
    kind === "first-admin"
      ? "You are the owner of"
      : invitedBy === null
        ? "You are invited to"
        : `${invitedBy} invited you to`;
  return {
    title: `Join ${organisation}`,
    description: (
      <>
        {who} {organisation} on {server}. Create your password to sign in.
      </>
    ),
  };
}

function problemsOf({
  typesEmail,
  email,
  typesName,
  name,
  password,
  confirm,
}: {
  typesEmail: boolean;
  email: string;
  typesName: boolean;
  name: string;
  password: string;
  confirm: string;
}): Problems {
  const problems: Problems = {};
  if (typesEmail && email.trim() === "") {
    problems.email = "Enter your email.";
  }
  if (typesName && !memberNameSchema.safeParse(name).success) {
    problems.name = "Enter your name.";
  }
  if (!accessLinkPasswordSchema.safeParse(password).success) {
    problems.password =
      password.length < MIN_PASSWORD
        ? `Use at least ${String(MIN_PASSWORD)} characters.`
        : "Use a shorter password.";
  } else if (confirm !== password) {
    problems.confirm = "The two passwords don't match.";
  }
  return problems;
}

function JoinActions({
  kind,
  pending,
  refused,
  copiesConversations,
  onNotNow,
}: Pick<
  JoinFormProps,
  "kind" | "pending" | "refused" | "copiesConversations" | "onNotNow"
>) {
  if (refused) {
    return (
      <div className="flex items-center gap-3 pt-2">
        <Button size="sm" asChild>
          <Link to="/" onClick={onNotNow}>
            Back to Verdikt
          </Link>
        </Button>
      </div>
    );
  }
  return (
    <>
      {copiesConversations && (
        <p className="pt-1 text-note-muted">
          {MESSAGES["CONVERSATIONS.COPIED_TO_SERVER"].text}
        </p>
      )}
      <div className="flex items-center gap-3 pt-2">
        <Button type="submit" size="sm" disabled={pending}>
          {kind === "reset"
            ? "Save password and sign in"
            : "Create password and join"}
          <ShortcutHint id="confirm" tone="on-primary" className="ml-1" />
        </Button>
        <Button variant="ghost" size="sm" asChild>
          <Link to="/" onClick={onNotNow}>
            Not now
          </Link>
        </Button>
      </div>
    </>
  );
}

export function JoinForm({
  kind,
  organisation,
  host,
  invitedBy,
  email,
  suggestedName,
  pending,
  error,
  refused,
  copiesConversations,
  onSubmit,
  onNotNow,
}: JoinFormProps) {
  const showsEmail = kind !== "reset";
  const typesEmail = showsEmail && email === null;
  const typesName = kind !== "reset";
  const [typedEmail, setTypedEmail] = useState("");
  const [name, setName] = useState(suggestedName ?? "");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [problems, setProblems] = useState<Problems>({});
  const firstField = useRef<HTMLInputElement>(null);
  const emailError =
    problems.email ?? (error?.field === "email" ? error.text : undefined);
  const formError = error?.field === "form" ? error : null;

  useEffect(() => {
    firstField.current?.focus();
  }, []);

  const submit = (): void => {
    if (pending) {
      return;
    }
    const found = problemsOf({
      typesEmail,
      email: typedEmail,
      typesName,
      name,
      password,
      confirm,
    });
    setProblems(found);
    if (Object.keys(found).length > 0) {
      return;
    }
    onSubmit({
      email: typesEmail ? typedEmail.trim() : null,
      password,
      name: typesName ? name.trim() : null,
    });
  };

  useConfirm(submit, !refused);
  const header = headerOf({ kind, organisation, host, invitedBy, email });

  return (
    <>
      <PageHeader
        scale="blocking"
        title={header.title}
        description={header.description}
      />
      <form
        aria-label={
          kind === "reset" ? "Choose a new password" : "Create your password"
        }
        className="flex flex-col gap-3"
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          submit();
        }}
      >
        {showsEmail && (
          <JoinField
            id="join-email"
            label="Email"
            error={emailError}
            inputRef={typesEmail ? firstField : undefined}
            type="email"
            autoComplete="email"
            placeholder={typesEmail ? "you@your-company.com" : undefined}
            readOnly={!typesEmail || refused}
            value={email ?? typedEmail}
            onChange={setTypedEmail}
          />
        )}
        {typesName && (
          <JoinField
            id="join-name"
            label="Your name"
            error={problems.name}
            type="text"
            autoComplete="name"
            placeholder="How your team will see you"
            maxLength={memberNameSchema.maxLength ?? undefined}
            readOnly={refused}
            value={name}
            onChange={setName}
          />
        )}
        {!refused && (
          <div className="grid grid-cols-2 gap-3">
            <JoinField
              id="join-password"
              label="Password"
              error={problems.password}
              inputRef={typesEmail ? undefined : firstField}
              type="password"
              autoComplete="new-password"
              placeholder={`At least ${String(MIN_PASSWORD)} characters`}
              value={password}
              onChange={setPassword}
            />
            <JoinField
              id="join-confirm"
              label="Confirm password"
              error={problems.confirm}
              type="password"
              autoComplete="new-password"
              placeholder="Once more"
              value={confirm}
              onChange={setConfirm}
            />
          </div>
        )}
        {formError !== null && (
          <ErrorLine
            id={FORM_ERROR_ID}
            text={formError.text}
            offline={formError.offline}
          />
        )}
        <JoinActions
          kind={kind}
          pending={pending}
          refused={refused}
          copiesConversations={copiesConversations}
          onNotNow={onNotNow}
        />
      </form>
    </>
  );
}
