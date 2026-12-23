import type {
  SecretFound,
  StartCheck,
  StartQuestion,
  StartSecret,
  StartSignIn,
} from "@repo/sdk";
import { Link } from "@tanstack/react-router";

import { ScriptCardHead } from "~/components/script-card-head";
import { ScriptLines } from "~/components/script-lines";
import { ScriptQuestionDialog } from "~/components/script-question-dialog";
import { Badge } from "~/components/ui/badge";
import { Button } from "~/components/ui/button";
import { Card } from "~/components/ui/card";
import { formatCount } from "~/lib/format";
import { MESSAGES } from "~/lib/messages";
import { THIS_DEVICE } from "~/lib/secret-place";

type FlowScriptsTrustDialogProps = {
  check: StartCheck;
  onTrust: () => void;
  onCancel: () => void;
  onAddSecret: () => void;
  onSignIn: (server: string) => void;
  signingIn: string | null;
};

const SECRET_CHIPS = {
  device: { label: THIS_DEVICE.device, variant: "yours", add: false },
  shell: { label: "shell", variant: "tag", add: false },
  limited: { label: "other flows only", variant: "caution", add: true },
  missing: { label: "missing", variant: "destructive", add: true },
  unreadable: { label: "unreadable", variant: "destructive", add: false },
} as const satisfies Record<
  SecretFound,
  {
    label: string;
    variant: "yours" | "tag" | "caution" | "destructive";
    add: boolean;
  }
>;

const PLACES = {
  organisation: {
    new: "organisation, new",
    changed: "organisation, changed",
  },
  project: { new: "project, new", changed: "project, changed" },
} as const satisfies Record<
  StartQuestion["level"],
  Record<StartQuestion["reason"], string>
>;

function unfoundSecrets({ secrets }: StartCheck): StartSecret[] {
  return secrets.filter(({ ready }) => !ready);
}

function unsignedServers({ signIns }: StartCheck): StartSignIn[] {
  return signIns.filter(({ signedIn }) => !signedIn);
}

export function startsWithQuestion(check: StartCheck): boolean {
  return (
    check.refused !== null ||
    check.missing.length > 0 ||
    unfoundSecrets(check).length > 0 ||
    unsignedServers(check).length > 0 ||
    check.questions.length > 0
  );
}

function flowLabel(flow: string | null): string {
  return flow === null ? "This flow" : `/${flow}`;
}

function titleOf(check: StartCheck): string {
  const { flow, refused, missing, secrets, questions } = check;
  if (refused !== null) {
    return MESSAGES["FLOW_START.REFUSED"].text;
  }
  if (missing.length > 0) {
    return missing.length === 1
      ? "This flow requires a command Verdikt cannot find"
      : "This flow requires commands Verdikt cannot find";
  }
  if (unfoundSecrets(check).length > 0) {
    return secrets.length === 1
      ? `${flowLabel(flow)} needs a secret`
      : `${flowLabel(flow)} needs ${formatCount(secrets.length)} secrets`;
  }
  const unsigned = unsignedServers(check).length;
  if (unsigned > 0) {
    return unsigned === 1
      ? `${flowLabel(flow)} needs you to sign in to a server`
      : `${flowLabel(flow)} needs you to sign in to ${formatCount(unsigned)} servers`;
  }
  return questions.length === 1
    ? "Run the script of this flow?"
    : `Run the ${formatCount(questions.length)} scripts of this flow?`;
}

function descriptionOf(check: StartCheck): string {
  if (check.refused !== null) {
    return MESSAGES["FLOW_START.REFUSED"].detail;
  }
  if (check.missing.length > 0) {
    return MESSAGES["FLOW_START.MISSING"].detail;
  }
  if (unfoundSecrets(check).length > 0) {
    return MESSAGES["FLOW_START.SECRETS"].detail;
  }
  return unsignedServers(check).length > 0
    ? MESSAGES["FLOW_START.SIGN_IN"].detail
    : MESSAGES["FLOW_START.QUESTION"].text;
}

function SecretRows({
  secrets,
  onAdd,
}: {
  secrets: StartSecret[];
  onAdd: () => void;
}) {
  return (
    <div className="flex flex-col gap-2">
      <Card size="list" role="list" aria-label="Secrets of this flow">
        {secrets.map(({ name, found }) => (
          <div
            role="listitem"
            key={name}
            className="flex min-h-11 items-center gap-3 px-4 py-2"
          >
            <span className="min-w-0 flex-1 truncate font-mono text-row">
              {name}
            </span>
            <Badge variant={SECRET_CHIPS[found].variant}>
              {SECRET_CHIPS[found].label}
            </Badge>
            {SECRET_CHIPS[found].add ? (
              <Button size="sm" variant="ghost" asChild>
                <Link
                  to="/settings/secrets"
                  aria-label={`Add ${name}`}
                  onClick={onAdd}
                >
                  Add
                </Link>
              </Button>
            ) : null}
          </div>
        ))}
      </Card>
      <p className="text-note-muted">
        Looked up on {THIS_DEVICE.device}, then in your shell.
      </p>
    </div>
  );
}

function hostOf(url: string): string {
  return URL.canParse(url) ? new URL(url).host : url;
}

function SignInRows({
  signIns,
  signingIn,
  onSignIn,
}: {
  signIns: StartSignIn[];
  signingIn: string | null;
  onSignIn: (server: string) => void;
}) {
  return (
    <div className="flex flex-col gap-2">
      <Card size="list" role="list" aria-label="MCP servers of this flow">
        {signIns.map(({ server, url, signedIn }) => (
          <div
            role="listitem"
            key={server}
            className="flex min-h-11 items-center gap-3 px-4 py-2"
          >
            <span className="min-w-0 flex-1 truncate font-mono text-row">
              {server}
              <span className="ml-2 text-note-muted">{hostOf(url)}</span>
            </span>
            {signedIn ? (
              <Badge variant="yours">signed in</Badge>
            ) : (
              <Badge variant="destructive">not signed in</Badge>
            )}
            {signedIn ? null : (
              <Button
                size="sm"
                variant="ghost"
                aria-label={`Sign in to ${server}`}
                disabled={signingIn !== null}
                onClick={() => {
                  onSignIn(server);
                }}
              >
                {signingIn === server ? "Waiting…" : "Sign in"}
              </Button>
            )}
          </div>
        ))}
      </Card>
      <p className="text-note-muted">
        The sign-in stays on {THIS_DEVICE.device}; no step gets it.
      </p>
    </div>
  );
}

function QuestionCard({ question }: { question: StartQuestion }) {
  return (
    <Card tone="code" size="list" className="max-h-56 min-h-0 shrink-0">
      <ScriptCardHead
        name={question.script}
        place={PLACES[question.level][question.reason]}
        diff={question.diff}
      />
      <ScriptLines
        label={question.script}
        content={question.content}
        diff={question.diff}
      />
    </Card>
  );
}

export function FlowScriptsTrustDialog({
  check,
  onTrust,
  onCancel,
  onAddSecret,
  onSignIn,
  signingIn,
}: FlowScriptsTrustDialogProps) {
  const lacking = unfoundSecrets(check).length > 0;
  const unsigned = unsignedServers(check).length > 0;
  const blocked =
    check.refused !== null || check.missing.length > 0 || lacking || unsigned;
  return (
    <ScriptQuestionDialog
      title={titleOf(check)}
      description={descriptionOf(check)}
      safe={{ label: "Cancel", onClick: onCancel }}
      trust={blocked ? null : { label: "Trust and start", onClick: onTrust }}
    >
      <div className="flex min-h-0 flex-col gap-3 overflow-y-auto px-5">
        {check.refused !== null ? (
          <p className="font-mono text-command">{check.refused}</p>
        ) : check.missing.length > 0 ? (
          <ul aria-label="Missing commands" className="flex flex-col gap-1">
            {check.missing.map((command) => (
              <li key={command} className="font-mono text-command">
                {command}
              </li>
            ))}
          </ul>
        ) : lacking ? (
          <SecretRows secrets={check.secrets} onAdd={onAddSecret} />
        ) : unsigned ? (
          <SignInRows
            signIns={check.signIns}
            signingIn={signingIn}
            onSignIn={onSignIn}
          />
        ) : (
          check.questions.map((question) => (
            <QuestionCard
              key={`${question.root}:${question.script}`}
              question={question}
            />
          ))
        )}
      </div>
    </ScriptQuestionDialog>
  );
}
