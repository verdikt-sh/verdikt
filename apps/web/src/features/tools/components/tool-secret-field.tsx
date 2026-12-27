import type { StartSecret } from "@repo/sdk";

import { ErrorLine } from "~/components/error-line";
import { Badge } from "~/components/ui/badge";
import { Field, FieldLabel } from "~/components/ui/field";
import { Input } from "~/components/ui/input";
import { MESSAGES } from "~/lib/messages";

type ToolSecretFieldProps = {
  id: string;
  secret: StartSecret;
  repoName: string | null;
  envFileUnreadable: boolean;
  value: string;
  error: string | null;
  saving: boolean;
  onChange: (value: string) => void;
};

function whyAsked({
  secret: { found },
  repoName,
  envFileUnreadable,
}: Pick<
  ToolSecretFieldProps,
  "secret" | "repoName" | "envFileUnreadable"
>): string {
  if (found === "limited") return MESSAGES["SECRET.OPENED"].text;
  if (repoName === null) return "Not in Settings › Secrets";
  return envFileUnreadable
    ? `Not in Settings › Secrets, and the .env of ${repoName} could not be read`
    : `Not in Settings › Secrets, nor in the .env of ${repoName}`;
}

export function ToolSecretField({
  id,
  secret,
  repoName,
  envFileUnreadable,
  value,
  error,
  saving,
  onChange,
}: ToolSecretFieldProps) {
  return (
    <Field>
      <FieldLabel htmlFor={id} className="items-center">
        <span className="font-mono text-row">{secret.name}</span>
        {secret.found === "limited" ? (
          <Badge variant="caution">Not for this tool</Badge>
        ) : (
          <Badge variant="destructive">Missing</Badge>
        )}
      </FieldLabel>
      <p id={`${id}-note`} className="text-note-muted">
        {whyAsked({ secret, repoName, envFileUnreadable })}
      </p>
      <Input
        id={id}
        type="password"
        autoComplete="off"
        spellCheck={false}
        readOnly={saving}
        aria-invalid={error === null ? undefined : true}
        aria-describedby={error === null ? `${id}-note` : `${id}-error`}
        value={value}
        onChange={(event) => {
          onChange(event.target.value);
        }}
      />
      {error !== null && <ErrorLine id={`${id}-error`} text={error} />}
    </Field>
  );
}
